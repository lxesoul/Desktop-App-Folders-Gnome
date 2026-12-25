import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {DROPLET_PRESETS} from './glassPainter.js';

const DATA_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'desktop-app-folders']);
const STORE_PATH = GLib.build_filenamev([DATA_DIR, 'folders.json']);

export const DEFAULT_TILE_SIZE = 172;
export const DROPLET_PAD = 18;
export const LABEL_ALLOWANCE = 32;
export const MIN_GAP_X = 14;
export const MIN_GAP_Y = 12;

export const MOTION_PRESETS = [
    {id: 'ripple', label: 'Ripple'},
    {id: 'pop', label: 'Pop'},
    {id: 'float', label: 'Float Up'},
    {id: 'bloom', label: 'Bloom'},
    {id: 'tilt', label: 'Tilt'},
    {id: 'bounce', label: 'Bounce'},
];

export const IDLE_MOTIONS = [
    {id: 'none', label: 'Still'},
    {id: 'float', label: 'Float'},
    {id: 'breathe', label: 'Breathe'},
    {id: 'jiggle', label: 'Jiggle'},
];

const VALID_MOTIONS = new Set(MOTION_PRESETS.map(m => m.id));
const VALID_IDLE = new Set(IDLE_MOTIONS.map(m => m.id));

export function getFolderBox(x, y, size) {
    const s = size ?? DEFAULT_TILE_SIZE;
    return {
        x: x + DROPLET_PAD,
        y: y + DROPLET_PAD,
        w: s,
        h: s + LABEL_ALLOWANCE,
    };
}

export function boxesTooClose(a, b, gapX = MIN_GAP_X, gapY = MIN_GAP_Y) {
    return (
        a.x < b.x + b.w + gapX &&
        a.x + a.w + gapX > b.x &&
        a.y < b.y + b.h + gapY &&
        a.y + a.h + gapY > b.y
    );
}

export function clampFolderXY(x, y, size, area) {
    const s = size ?? DEFAULT_TILE_SIZE;
    const totalW = s + DROPLET_PAD * 2;
    const totalH = totalW + LABEL_ALLOWANCE;
    const minX = (area?.x ?? 0) + 4 - DROPLET_PAD;
    const minY = (area?.y ?? 32) + 4 - DROPLET_PAD;
    const maxX = Math.max(minX, (area?.x ?? 0) + (area?.width ?? 1920) - totalW - 4 + DROPLET_PAD);
    const maxY = Math.max(minY, (area?.y ?? 32) + (area?.height ?? 1080) - totalH - 4 + DROPLET_PAD);
    return [
        Math.round(Math.max(minX, Math.min(maxX, x))),
        Math.round(Math.max(minY, Math.min(maxY, y))),
    ];
}

/**
 * Resolve desired drag position (desX, desY) so the dragged folder can NEVER
 * overlap or get closer than MIN_GAP_X / MIN_GAP_Y to any other folder.
 * Slides smoothly along the free axis when pushing against another folder.
 */
export function constrainDragPosition(desX, desY, curX, curY, size, otherFolders, area) {
    const [tx, ty] = clampFolderXY(desX, desY, size, area);
    const isClear = (x, y) => {
        const box = getFolderBox(x, y, size);
        return otherFolders.every(o => !boxesTooClose(box, getFolderBox(o.x, o.y, o.size)));
    };

    if (isClear(tx, ty))
        return [tx, ty];

    // Axis-separated smooth sliding against neighboring droplets
    const [sx, sy] = clampFolderXY(tx, curY, size, area);
    if (isClear(sx, sy))
        return [sx, sy];

    const [vx, vy] = clampFolderXY(curX, ty, size, area);
    if (isClear(vx, vy))
        return [vx, vy];

    // Iterative minimum-penetration push-out (handles multi-folder corners cleanly)
    let px = tx;
    let py = ty;
    for (let iter = 0; iter < 4; iter++) {
        let moved = false;
        const box = getFolderBox(px, py, size);
        for (const o of otherFolders) {
            const ob = getFolderBox(o.x, o.y, o.size);
            if (!boxesTooClose(box, ob))
                continue;
            const pushLeft = (ob.x - MIN_GAP_X) - (box.x + box.w);
            const pushRight = (ob.x + ob.w + MIN_GAP_X) - box.x;
            const pushUp = (ob.y - MIN_GAP_Y) - (box.y + box.h);
            const pushDown = (ob.y + ob.h + MIN_GAP_Y) - box.y;
            const candidates = [pushLeft, pushRight, pushUp, pushDown];
            const best = candidates.reduce((acc, v) => Math.abs(v) < Math.abs(acc) ? v : acc, pushLeft);
            if (best === pushLeft || best === pushRight)
                px += best;
            else
                py += best;
            [px, py] = clampFolderXY(px, py, size, area);
            moved = true;
            break;
        }
        if (!moved)
            break;
    }
    if (isClear(px, py))
        return [px, py];

    return [curX, curY];
}

export function findFreeSpot(prefX, prefY, size, otherFolders, area) {
    const [bx, by] = clampFolderXY(prefX, prefY, size, area);
    const isClear = (x, y) => {
        const box = getFolderBox(x, y, size);
        return otherFolders.every(o => !boxesTooClose(box, getFolderBox(o.x, o.y, o.size)));
    };
    if (isClear(bx, by))
        return [bx, by];

    const stepX = (size ?? DEFAULT_TILE_SIZE) + MIN_GAP_X;
    const stepY = (size ?? DEFAULT_TILE_SIZE) + LABEL_ALLOWANCE + MIN_GAP_Y;
    for (let ring = 1; ring <= 8; ring++) {
        for (let dy = -ring; dy <= ring; dy++) {
            for (let dx = -ring; dx <= ring; dx++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring)
                    continue;
                const [cx, cy] = clampFolderXY(bx + dx * stepX, by + dy * stepY, size, area);
                if (isClear(cx, cy))
                    return [cx, cy];
            }
        }
    }
    return [bx, by];
}

export function makeId() {
    return GLib.uuid_string_random().replace(/-/g, '').slice(0, 8);
}

export function listInstalledApps() {
    const appSys = Shell.AppSystem.get_default();
    const apps = appSys.get_installed()
        .filter(info => info.should_show())
        .filter(info => {
            const id = info.get_id() ?? '';
            return id && id !== 'desktop-app-folders.desktop' && !id.startsWith('app-folder-');
        });
    const seen = new Set();
    const out = [];
    for (const info of apps) {
        const id = info.get_id();
        if (seen.has(id))
            continue;
        seen.add(id);
        out.push({
            kind: 'app',
            ref: id,
            name: info.get_name() || id,
            description: info.get_description() || '',
            gicon: info.get_icon(),
            appInfo: info,
        });
    }
    out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    return out;
}

export function resolveItem(entry) {
    const kind = entry?.kind ?? 'app';
    const ref = String(entry?.ref ?? '');
    if (kind === 'app') {
        const appInfo = GioUnix.DesktopAppInfo.new(ref);
        if (appInfo) {
            return {
                kind: 'app',
                ref,
                name: appInfo.get_name() || ref,
                description: appInfo.get_description() || '',
                gicon: appInfo.get_icon(),
                appInfo,
                missing: false,
            };
        }
        return {kind: 'app', ref, name: ref.replace(/\.desktop$/, ''), gicon: null, appInfo: null, missing: true};
    }

    if (kind === 'desktop_file') {
        try {
            const appInfo = GioUnix.DesktopAppInfo.new_from_filename(ref);
            if (appInfo) {
                return {
                    kind: 'desktop_file',
                    ref,
                    name: appInfo.get_name() || GLib.path_get_basename(ref),
                    description: appInfo.get_description() || '',
                    gicon: appInfo.get_icon(),
                    appInfo,
                    missing: false,
                };
            }
        } catch {
            // fall through
        }
        return {kind: 'desktop_file', ref, name: GLib.path_get_basename(ref), gicon: null, missing: true};
    }

    const gfile = Gio.File.new_for_path(ref);
    if (gfile.query_exists(null)) {
        let gicon = null;
        try {
            const info = gfile.query_info('standard::icon', Gio.FileQueryInfoFlags.NONE, null);
            gicon = info.get_icon();
        } catch {
            gicon = new Gio.ThemedIcon({name: 'text-x-generic'});
        }
        return {kind: 'file', ref, name: GLib.path_get_basename(ref), gicon, missing: false};
    }
    return {kind: 'file', ref, name: GLib.path_get_basename(ref), gicon: null, missing: true};
}

export function launchItem(item) {
    try {
        if ((item.kind === 'app' || item.kind === 'desktop_file') && item.appInfo) {
            const ctx = global.create_app_launch_context(0, -1);
            item.appInfo.launch([], ctx);
            return true;
        }
        if (item.kind === 'file') {
            const gfile = Gio.File.new_for_path(item.ref);
            const ctx = global.create_app_launch_context(0, -1);
            Gio.AppInfo.launch_default_for_uri(gfile.get_uri(), ctx);
            return true;
        }
    } catch (err) {
        console.error('[DesktopAppFolders] Launch failed:', item.ref, err);
    }
    return false;
}

export class FolderStore {
    constructor(onExternalChange) {
        this._onExternalChange = onExternalChange;
        this.folders = [];
        this.locked = false;
        this._ignoreMonitor = false;
        this._monitor = null;
        GLib.mkdir_with_parents(DATA_DIR, 0o755);
        this.load();
        this._setupMonitor();
    }

    _setupMonitor() {
        try {
            const file = Gio.File.new_for_path(STORE_PATH);
            this._monitor = file.monitor_file(Gio.FileMonitorFlags.NONE, null);
            this._monitorId = this._monitor.connect('changed', (_m, _f, _o, eventType) => {
                if (this._ignoreMonitor)
                    return;
                if (eventType === Gio.FileMonitorEvent.CHANGES_DONE_HINT ||
                    eventType === Gio.FileMonitorEvent.CREATED ||
                    eventType === Gio.FileMonitorEvent.MOVED_IN) {
                    this.load();
                    this._onExternalChange?.();
                }
            });
        } catch (err) {
            console.warn('[DesktopAppFolders] File monitor unavailable:', err);
        }
    }

    destroy() {
        if (this._monitor) {
            if (this._monitorId)
                this._monitor.disconnect(this._monitorId);
            this._monitor.cancel();
            this._monitor = null;
        }
    }

    load() {
        const file = Gio.File.new_for_path(STORE_PATH);
        if (!file.query_exists(null)) {
            this.folders = this._defaultFolders();
            this.save();
            return;
        }
        try {
            const [ok, bytes] = file.load_contents(null);
            if (!ok)
                return;
            const raw = JSON.parse(new TextDecoder().decode(bytes));
            this.locked = Boolean(raw.locked);
            const list = Array.isArray(raw.folders) ? raw.folders : [];
            this.folders = list.map((f, idx) => this._normalizeFolder(f, idx));
            // Assign clean spread positions if any folder lacks coordinates
            this._ensurePositions();
        } catch (err) {
            console.error('[DesktopAppFolders] Failed to parse folders.json:', err);
            this.folders = [];
        }
    }

    _normalizeFolder(raw, idx) {
        const items = [];
        for (const it of raw.items ?? []) {
            if (typeof it === 'string')
                items.push({kind: 'app', ref: it});
            else if (it?.ref)
                items.push({kind: it.kind || 'app', ref: String(it.ref)});
        }
        const gridMode = ['3x2', '3x3', '2x2'].includes(raw.grid_mode) ? raw.grid_mode : '3x2';
        const color = DROPLET_PRESETS[raw.color] ? raw.color : 'crystal';
        const size = Number.isFinite(raw.size) ? Math.max(136, Math.min(230, Math.round(raw.size))) : DEFAULT_TILE_SIZE;
        const motion = VALID_MOTIONS.has(raw.motion) ? raw.motion : 'float';
        const idleMotion = VALID_IDLE.has(raw.idle_motion) ? raw.idle_motion : 'float';
        return {
            id: String(raw.id || makeId()),
            name: String(raw.name || `Folder ${idx + 1}`).trim() || 'Folder',
            color,
            grid_mode: gridMode,
            size,
            motion,
            idle_motion: idleMotion,
            x: Number.isFinite(raw.x) ? Math.round(raw.x) : null,
            y: Number.isFinite(raw.y) ? Math.round(raw.y) : null,
            items,
            rev: Number.isFinite(raw.rev) ? raw.rev : 1,
            created_at: raw.created_at ?? Date.now() / 1000,
            updated_at: raw.updated_at ?? Date.now() / 1000,
            icon_path: raw.icon_path ?? '',
        };
    }

    _defaultFolders() {
        const apps = listInstalledApps();
        const installed = new Set(apps.map(a => a.ref));
        const pickByCategories = (cats, excludeSet, maxCount = 6, seed = []) => {
            const chosen = [];
            for (const id of seed) {
                if (chosen.length >= maxCount)
                    break;
                if (installed.has(id) && !chosen.includes(id))
                    chosen.push(id);
            }
            for (const app of apps) {
                if (chosen.length >= maxCount)
                    break;
                if (chosen.includes(app.ref) || excludeSet.has(app.ref))
                    continue;
                const appCats = (app.appInfo?.get_categories?.() ?? '').split(';');
                if (cats.some(c => appCats.includes(c)))
                    chosen.push(app.ref);
            }
            return chosen;
        };

        const used = new Set();
        const defs = [
            {
                name: 'Utilities',
                color: 'crystal',
                x: 42,
                y: 56,
                cats: ['Utility', 'Core', 'Calculator', 'TextEditor'],
                seed: [
                    'org.gnome.Settings.desktop',
                    'org.gnome.Nautilus.desktop',
                    'org.gnome.Calculator.desktop',
                    'org.gnome.TextEditor.desktop',
                    'org.gnome.Terminal.desktop',
                    'org.gnome.Ptyxis.desktop',
                ],
            },
            {
                name: 'Internet',
                color: 'glacier',
                x: 244,
                y: 56,
                cats: ['WebBrowser', 'Network', 'Email', 'Chat'],
                seed: [
                    'firefox.desktop',
                    'firefox_firefox.desktop',
                    'org.gnome.Epiphany.desktop',
                    'google-chrome.desktop',
                    'chromium.desktop',
                    'org.mozilla.Thunderbird.desktop',
                ],
            },
            {
                name: 'Media',
                color: 'violet',
                x: 42,
                y: 286,
                cats: ['AudioVideo', 'Audio', 'Video', 'Graphics', 'Photography'],
                seed: [
                    'org.gnome.Loupe.desktop',
                    'org.gnome.eog.desktop',
                    'org.gnome.Totem.desktop',
                    'org.gnome.Rhythmbox3.desktop',
                    'vlc.desktop',
                    'mpv.desktop',
                ],
            },
            {
                name: 'System',
                color: 'emerald',
                x: 244,
                y: 286,
                cats: ['System', 'Settings', 'Monitor', 'Development'],
                seed: [
                    'org.gnome.SystemMonitor.desktop',
                    'net.nokyan.Resources.desktop',
                    'org.gnome.DiskUtility.desktop',
                    'org.gnome.baobab.desktop',
                    'org.gnome.Logs.desktop',
                    'org.gnome.Extensions.desktop',
                ],
            },
        ];

        const built = defs.map((d, i) => {
            const picked = pickByCategories(d.cats, used, 6, d.seed);
            picked.forEach(id => used.add(id));
            return {
                id: makeId(),
                name: d.name,
                color: d.color,
                grid_mode: '3x2',
                size: DEFAULT_TILE_SIZE,
                motion: 'float',
                idle_motion: 'float',
                x: d.x,
                y: d.y,
                items: picked.map(ref => ({kind: 'app', ref})),
                rev: 1,
                created_at: Date.now() / 1000 + i,
                updated_at: Date.now() / 1000 + i,
                icon_path: '',
            };
        }).filter(f => f.items.length > 0);

        // Fallback if a minimal environment had none matching the categories above
        if (built.length === 0 && apps.length > 0) {
            built.push({
                id: makeId(),
                name: 'Apps',
                color: 'crystal',
                grid_mode: '3x2',
                size: DEFAULT_TILE_SIZE,
                motion: 'float',
                idle_motion: 'float',
                x: 42,
                y: 56,
                items: apps.slice(0, 6).map(a => ({kind: 'app', ref: a.ref})),
                rev: 1,
                created_at: Date.now() / 1000,
                updated_at: Date.now() / 1000,
                icon_path: '',
            });
        }
        return built;
    }

    _ensurePositions() {
        const cols = 2;
        this.folders.forEach((f, idx) => {
            if (f.x === null || f.y === null) {
                const col = idx % cols;
                const row = Math.floor(idx / cols);
                f.x = 42 + col * 204;
                f.y = 58 + row * 230;
            }
        });
    }

    save() {
        GLib.mkdir_with_parents(DATA_DIR, 0o755);
        const payload = JSON.stringify({
            version: 2,
            locked: this.locked,
            folders: this.folders,
        }, null, 2) + '\n';
        const tmpPath = `${STORE_PATH}.tmp`;
        this._ignoreMonitor = true;
        try {
            GLib.file_set_contents(tmpPath, payload);
            Gio.File.new_for_path(tmpPath).move(
                Gio.File.new_for_path(STORE_PATH),
                Gio.FileCopyFlags.OVERWRITE,
                null,
                null
            );
        } catch (err) {
            console.error('[DesktopAppFolders] Save failed:', err);
        } finally {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
                this._ignoreMonitor = false;
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    get(id) {
        return this.folders.find(f => f.id === id) ?? null;
    }

    createFolder(name, x = 80, y = 80, color = 'crystal', items = [], gridMode = '3x2') {
        const folder = {
            id: makeId(),
            name: (name || 'New Folder').trim() || 'New Folder',
            color: DROPLET_PRESETS[color] ? color : 'crystal',
            grid_mode: ['3x2', '3x3', '2x2'].includes(gridMode) ? gridMode : '3x2',
            size: DEFAULT_TILE_SIZE,
            motion: 'float',
            idle_motion: 'float',
            x: Math.round(x),
            y: Math.round(y),
            items: items.map(it => ({kind: it.kind || 'app', ref: String(it.ref)})),
            rev: 1,
            created_at: Date.now() / 1000,
            updated_at: Date.now() / 1000,
            icon_path: '',
        };
        this.folders.push(folder);
        this.save();
        return folder;
    }

    deleteFolder(id) {
        const before = this.folders.length;
        this.folders = this.folders.filter(f => f.id !== id);
        if (this.folders.length !== before) {
            this.save();
            return true;
        }
        return false;
    }

    renameFolder(id, newName) {
        const f = this.get(id);
        const clean = (newName || '').trim();
        if (!f || !clean)
            return false;
        f.name = clean;
        f.updated_at = Date.now() / 1000;
        this.save();
        return true;
    }

    setPosition(id, x, y) {
        const f = this.get(id);
        if (!f)
            return;
        f.x = Math.round(x);
        f.y = Math.round(y);
        f.updated_at = Date.now() / 1000;
        this.save();
    }

    setStyle(id, {color, grid_mode, size, motion, idle_motion}) {
        const f = this.get(id);
        if (!f)
            return;
        if (color && DROPLET_PRESETS[color])
            f.color = color;
        if (grid_mode && ['3x2', '3x3', '2x2'].includes(grid_mode))
            f.grid_mode = grid_mode;
        if (Number.isFinite(size))
            f.size = Math.max(136, Math.min(230, Math.round(size)));
        if (motion && VALID_MOTIONS.has(motion))
            f.motion = motion;
        if (idle_motion && VALID_IDLE.has(idle_motion))
            f.idle_motion = idle_motion;
        f.updated_at = Date.now() / 1000;
        this.save();
    }

    addItem(folderId, entry) {
        const f = this.get(folderId);
        if (!f || !entry?.ref)
            return false;
        const kind = entry.kind || 'app';
        if (f.items.some(it => it.kind === kind && it.ref === entry.ref))
            return false;
        f.items.push({kind, ref: String(entry.ref)});
        f.updated_at = Date.now() / 1000;
        this.save();
        return true;
    }

    removeItem(folderId, kind, ref) {
        const f = this.get(folderId);
        if (!f)
            return false;
        const before = f.items.length;
        f.items = f.items.filter(it => !(it.kind === kind && it.ref === ref));
        if (f.items.length !== before) {
            f.updated_at = Date.now() / 1000;
            this.save();
            return true;
        }
        return false;
    }

    reorderItem(folderId, srcKind, srcRef, dstKind, dstRef) {
        const f = this.get(folderId);
        if (!f || (srcKind === dstKind && srcRef === dstRef))
            return false;
        const si = f.items.findIndex(it => it.kind === srcKind && it.ref === srcRef);
        const di = f.items.findIndex(it => it.kind === dstKind && it.ref === dstRef);
        if (si < 0 || di < 0)
            return false;
        const [moved] = f.items.splice(si, 1);
        f.items.splice(di, 0, moved);
        f.updated_at = Date.now() / 1000;
        this.save();
        return true;
    }

    moveItemToFolder(srcFolderId, dstFolderId, kind, ref) {
        if (srcFolderId === dstFolderId)
            return false;
        const src = this.get(srcFolderId);
        const dst = this.get(dstFolderId);
        if (!src || !dst)
            return false;
        if (!src.items.some(it => it.kind === kind && it.ref === ref))
            return false;
        if (!dst.items.some(it => it.kind === kind && it.ref === ref))
            dst.items.push({kind, ref});
        src.items = src.items.filter(it => !(it.kind === kind && it.ref === ref));
        src.updated_at = Date.now() / 1000;
        dst.updated_at = Date.now() / 1000;
        this.save();
        return true;
    }

    resetPositions(area = null) {
        const cols = 4;
        const stepX = DEFAULT_TILE_SIZE + MIN_GAP_X + 6;
        const stepY = DEFAULT_TILE_SIZE + LABEL_ALLOWANCE + MIN_GAP_Y + 8;
        const startX = (area?.x ?? 0) + 42;
        const startY = (area?.y ?? 32) + 28;
        this.folders.forEach((f, idx) => {
            const [cx, cy] = clampFolderXY(
                startX + (idx % cols) * stepX,
                startY + Math.floor(idx / cols) * stepY,
                f.size,
                area
            );
            f.x = cx;
            f.y = cy;
        });
        this.save();
    }

    resolveAllOverlaps(area = null) {
        const placed = [];
        let changed = false;
        for (const f of this.folders) {
            const [nx, ny] = findFreeSpot(f.x ?? 42, f.y ?? 58, f.size, placed, area);
            if (nx !== f.x || ny !== f.y) {
                f.x = nx;
                f.y = ny;
                changed = true;
            }
            placed.push(f);
        }
        if (changed)
            this.save();
        return changed;
    }
}
