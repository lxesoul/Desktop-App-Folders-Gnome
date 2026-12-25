import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const DATA_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'desktop-app-folders']);
const STORE_PATH = GLib.build_filenamev([DATA_DIR, 'folders.json']);

const MOTIONS = [
    ['float', 'Float Up (Default)'],
    ['ripple', 'Ripple'],
    ['pop', 'Pop'],
    ['bloom', 'Bloom'],
    ['tilt', 'Tilt'],
    ['bounce', 'Bounce'],
];

const IDLES = [
    ['float', 'Float (Default)'],
    ['none', 'Still'],
    ['breathe', 'Breathe'],
    ['jiggle', 'Jiggle'],
];

const GRIDS = [
    ['3x2', '6 icons (3×2)'],
    ['3x3', '9 icons (3×3)'],
    ['2x2', '4 icons (2×2)'],
];

const TINTS = [
    ['crystal', 'Crystal'],
    ['glacier', 'Glacier'],
    ['ocean', 'Ocean'],
    ['violet', 'Iris'],
    ['emerald', 'Mint'],
    ['amber', 'Amber'],
    ['rose', 'Rose'],
    ['obsidian', 'Smoked'],
];

const SIZES = [
    [156, 'Medium (156 px)'],
    [172, 'Large (172 px)'],
    [204, 'XL (204 px)'],
];

function loadStore() {
    const file = Gio.File.new_for_path(STORE_PATH);
    if (!file.query_exists(null))
        return {version: 2, locked: false, folders: []};
    try {
        const [ok, bytes] = file.load_contents(null);
        if (!ok)
            return {version: 2, locked: false, folders: []};
        const raw = JSON.parse(new TextDecoder().decode(bytes));
        return {
            version: 2,
            locked: Boolean(raw.locked),
            folders: Array.isArray(raw.folders) ? raw.folders : [],
        };
    } catch {
        return {version: 2, locked: false, folders: []};
    }
}

function saveStore(data) {
    GLib.mkdir_with_parents(DATA_DIR, 0o755);
    const tmpPath = `${STORE_PATH}.tmp`;
    GLib.file_set_contents(tmpPath, JSON.stringify(data, null, 2) + '\n');
    Gio.File.new_for_path(tmpPath).move(
        Gio.File.new_for_path(STORE_PATH),
        Gio.FileCopyFlags.OVERWRITE,
        null,
        null
    );
}

function makeCombo(title, subtitle, entries) {
    const row = new Adw.ComboRow({title, subtitle});
    const model = new Gtk.StringList();
    for (const [, label] of entries)
        model.append(label);
    row.set_model(model);
    return row;
}

export default class DesktopAppFoldersPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        window.set_title('Desktop App Folders');
        window.set_default_size(560, 560);

        const data = loadStore();

        const page = new Adw.PreferencesPage({
            title: 'Settings',
            icon_name: 'view-grid-symbolic',
        });
        window.add(page);

        // Behavior group
        const behaviorGroup = new Adw.PreferencesGroup({
            title: 'Desktop Behavior',
            description: 'Changes apply immediately to your running desktop folders.',
        });
        const lockRow = new Adw.SwitchRow({
            title: 'Lock Folder Positions',
            subtitle: 'Prevent accidentally dragging folder droplets across the wallpaper',
            active: Boolean(data.locked),
        });
        lockRow.connect('notify::active', row => {
            const latest = loadStore();
            latest.locked = row.get_active();
            saveStore(latest);
        });
        behaviorGroup.add(lockRow);
        page.add(behaviorGroup);

        // Apply style & animation to all folders
        const styleGroup = new Adw.PreferencesGroup({
            title: 'Apply Style & Motion to All Folders',
            description: 'Pick your preferred settings below and apply them to every droplet at once.',
        });

        const motionRow = makeCombo('Open & Close Motion', 'Animation when opening, closing, or hovering folders', MOTIONS);
        const idleRow = makeCombo('Idle Droplet Motion', 'Gentle ambient movement on desktop droplets', IDLES);
        const gridRow = makeCombo('Preview Icon Grid', 'Number of app icons visible inside closed droplets', GRIDS);
        const sizeRow = makeCombo('Droplet Size', 'Diameter of each desktop folder droplet', SIZES);
        const tintRow = makeCombo('Glass Tint', 'Thick-glass water-droplet color tint', TINTS);

        // Preselect current first folder's values if present
        const sample = data.folders[0] ?? {};
        const setIdx = (row, list, val, fallbackIdx = 0) => {
            const i = list.findIndex(([k]) => k === val);
            row.set_selected(i >= 0 ? i : fallbackIdx);
        };
        setIdx(motionRow, MOTIONS, sample.motion ?? 'float', 0);
        setIdx(idleRow, IDLES, sample.idle_motion ?? 'float', 0);
        setIdx(gridRow, GRIDS, sample.grid_mode ?? '3x2', 0);
        setIdx(sizeRow, SIZES, sample.size ?? 172, 1);
        setIdx(tintRow, TINTS, sample.color ?? 'crystal', 0);

        styleGroup.add(motionRow);
        styleGroup.add(idleRow);
        styleGroup.add(gridRow);
        styleGroup.add(sizeRow);
        styleGroup.add(tintRow);

        const applyRow = new Adw.ActionRow({
            title: 'Apply to All Existing Folders',
            subtitle: `Updates ${data.folders.length} folder${data.folders.length === 1 ? '' : 's'} live`,
        });
        const applyBtn = new Gtk.Button({
            label: 'Apply',
            valign: Gtk.Align.CENTER,
            css_classes: ['suggested-action'],
        });
        applyBtn.connect('clicked', () => {
            const latest = loadStore();
            const motion = MOTIONS[motionRow.get_selected()][0];
            const idle_motion = IDLES[idleRow.get_selected()][0];
            const grid_mode = GRIDS[gridRow.get_selected()][0];
            const size = SIZES[sizeRow.get_selected()][0];
            const color = TINTS[tintRow.get_selected()][0];
            const now = Date.now() / 1000;
            for (const f of latest.folders) {
                f.motion = motion;
                f.idle_motion = idle_motion;
                f.grid_mode = grid_mode;
                f.size = size;
                f.color = color;
                f.updated_at = now;
            }
            saveStore(latest);
            window.add_toast(new Adw.Toast({title: 'Applied style and motion to all folders'}));
        });
        applyRow.add_suffix(applyBtn);
        applyRow.set_activatable_widget(applyBtn);
        styleGroup.add(applyRow);
        page.add(styleGroup);

        // Layout actions
        const layoutGroup = new Adw.PreferencesGroup({
            title: 'Layout',
            description: 'Arrange droplets cleanly without overlapping.',
        });

        const resetPosRow = new Adw.ActionRow({
            title: 'Reset Folder Positions',
            subtitle: 'Line all droplets back up cleanly in the upper-left area',
        });
        const resetPosBtn = new Gtk.Button({
            label: 'Reset',
            valign: Gtk.Align.CENTER,
        });
        resetPosBtn.connect('clicked', () => {
            const latest = loadStore();
            const stepX = 192;
            const stepY = 224;
            latest.folders.forEach((f, idx) => {
                f.x = 42 + (idx % 4) * stepX;
                f.y = 60 + Math.floor(idx / 4) * stepY;
            });
            saveStore(latest);
            window.add_toast(new Adw.Toast({title: 'Folder positions reset'}));
        });
        resetPosRow.add_suffix(resetPosBtn);
        resetPosRow.set_activatable_widget(resetPosBtn);
        layoutGroup.add(resetPosRow);

        const openTipRow = new Adw.ActionRow({
            title: 'Manage Individual Folders',
            subtitle: 'Click the “Folders” icon in your top bar to create, open, add apps, or delete folders.',
        });
        layoutGroup.add(openTipRow);
        page.add(layoutGroup);
    }
}
