import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {FolderWidget} from './src/folderWidget.js';
import {DROPLET_PRESETS} from './src/glassPainter.js';
import {OverlayManager} from './src/overlayManager.js';
import {DEFAULT_TILE_SIZE, findFreeSpot, FolderStore} from './src/store.js';

/**
 * Native GNOME Shell 50 Desktop App Folders extension.
 * Free-floating thick-glass water-droplet folders placed above the desktop
 * canvas and below normal application windows.
 */
export default class DesktopAppFoldersExtension extends Extension {
    enable() {
        this._widgets = new Map();
        this._signals = [];
        this._visible = true;
        this._newColor = 'crystal';

        this._reloadingCss = false;
        this._store = new FolderStore(() => {
            this._store.resolveAllOverlaps(Main.layoutManager.primaryMonitor);
            this._syncWidgets();
        });
        this._overlay = new OverlayManager(this._store, {
            onStoreChanged: () => this._syncWidgets(),
            findDropletAt: (x, y) => this._findDropletAt(x, y),
            getDropletById: id => this._widgets.get(id) ?? null,
            setLayerDimmed: dimmed => this._setLayerDimmed(dimmed),
        });

        this._layer = new St.Widget({
            style_class: 'daf-layer',
            reactive: false,
            x: 0,
            y: 0,
            width: global.stage.width,
            height: global.stage.height,
        });
        global.window_group.add_child(this._layer);

        this._connect(global.display, 'restacked', () => this._restackLayer());
        this._connect(global.display, 'window-created', () => this._restackLayer());
        this._connect(global.stage, 'notify::size', () => {
            if (this._layer)
                this._layer.set_size(global.stage.width, global.stage.height);
        });
        // Keep extension stylesheet loaded even if another theme extension reloads St.Theme
        const themeCtx = St.ThemeContext.get_for_stage(global.stage);
        this._connect(themeCtx, 'changed', () => this._ensureStylesheetLoaded());

        this._ensureStylesheetLoaded();
        this._buildTopBarIndicator();
        this._store.resolveAllOverlaps(Main.layoutManager.primaryMonitor);
        this._syncWidgets();
        this._restackLayer();
    }

    _ensureStylesheetLoaded() {
        if (this._reloadingCss || !this.path)
            return;
        try {
            const cssPath = GLib.build_filenamev([this.path, 'stylesheet.css']);
            const cssFile = Gio.File.new_for_path(cssPath);
            if (!cssFile.query_exists(null))
                return;
            const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            if (!theme)
                return;
            const loaded = theme.get_custom_stylesheets?.() ?? [];
            if (loaded.some(f => f.get_path() === cssPath))
                return;
            this._reloadingCss = true;
            theme.load_stylesheet(cssFile);
        } catch (err) {
            console.warn('[DesktopAppFolders] Stylesheet reload skipped:', err);
        } finally {
            this._reloadingCss = false;
        }
    }

    _connect(obj, signal, handler) {
        const id = obj.connect(signal, handler);
        this._signals.push([obj, id]);
    }

    _buildTopBarIndicator() {
        this._indicator = new PanelMenu.Button(0.0, 'App Folders', false);
        const btnBox = new St.BoxLayout({
            style_class: 'daf-topbar-btn',
            y_align: Clutter.ActorAlign.CENTER,
        });
        btnBox.add_child(new St.Icon({
            icon_name: 'view-grid-symbolic',
            style_class: 'system-status-icon',
        }));
        btnBox.add_child(new St.Label({
            text: 'Folders',
            style_class: 'daf-topbar-label',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        this._indicator.add_child(btnBox);

        // Rebuild dynamic "Your Folders" section cleanly each time the menu opens
        this._connect(this._indicator.menu, 'open-state-changed', (_m, isOpen) => {
            if (isOpen)
                this._rebuildFoldersMenuSection();
        });

        // 1. Quick Create New Folder block directly in the top bar
        const createSection = new PopupMenu.PopupMenuSection();
        const createItem = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        const createCol = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'daf-menu-create-box',
            x_expand: true,
        });
        createCol.add_child(new St.Label({
            text: 'New App Folder',
            style_class: 'daf-menu-section-title',
        }));

        const nameEntry = new St.Entry({
            style_class: 'daf-menu-entry',
            hint_text: 'Folder name (e.g. Games)…',
            can_focus: true,
            x_expand: true,
        });
        createCol.add_child(nameEntry);

        const tintRow = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'daf-menu-swatch-row',
        });
        const swatchButtons = {};
        const selectColor = key => {
            this._newColor = key;
            for (const [k, b] of Object.entries(swatchButtons)) {
                if (k === key)
                    b.add_style_class_name('daf-selected');
                else
                    b.remove_style_class_name('daf-selected');
            }
        };
        for (const [key, preset] of Object.entries(DROPLET_PRESETS)) {
            const sb = new St.Button({
                style_class: 'daf-swatch-sm',
                style: `background-color: ${preset.swatch};`,
            });
            sb.connect('clicked', () => selectColor(key));
            tintRow.add_child(sb);
            swatchButtons[key] = sb;
        }
        selectColor(this._newColor);
        createCol.add_child(tintRow);

        const createBtn = new St.Button({
            style_class: 'daf-menu-create-btn',
            label: '+ Create Folder & Add Apps',
            x_expand: true,
        });
        const doCreate = () => {
            const name = nameEntry.get_text().trim() || 'New Folder';
            nameEntry.set_text('');
            const m = Main.layoutManager.primaryMonitor ?? {x: 0, y: 32, width: global.stage.width || 1920, height: (global.stage.height || 1080) - 32};
            const [fx, fy] = findFreeSpot(m.x + 42, m.y + 58, DEFAULT_TILE_SIZE, this._store.folders, m);
            const created = this._store.createFolder(
                name,
                fx,
                fy,
                this._newColor,
                [],
                '3x2'
            );
            this._syncWidgets();
            this._indicator.menu.close();
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._overlay?.openFolderPicker(created.id, this._widgets.get(created.id));
                return GLib.SOURCE_REMOVE;
            });
        };
        createBtn.connect('clicked', doCreate);
        nameEntry.clutter_text.connect('activate', doCreate);
        createCol.add_child(createBtn);

        createItem.add_child(createCol);
        createSection.addMenuItem(createItem);
        this._indicator.menu.addMenuItem(createSection);

        this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 2. Open App Drawer (drag any installed app directly onto any folder droplet)
        const drawerItem = new PopupMenu.PopupMenuItem('Open App Drawer (Drag Apps to Folders)');
        drawerItem.connect('activate', () => {
            this._indicator.menu.close();
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._overlay?.openDrawer();
                return GLib.SOURCE_REMOVE;
            });
        });
        this._indicator.menu.addMenuItem(drawerItem);

        this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 3. Dynamic "Your Folders" section (Open / + Add Apps / Delete)
        const foldersHeader = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        foldersHeader.add_child(new St.Label({
            text: 'Your Folders',
            style_class: 'daf-menu-section-title',
        }));
        this._indicator.menu.addMenuItem(foldersHeader);

        this._foldersSection = new PopupMenu.PopupMenuSection();
        this._indicator.menu.addMenuItem(this._foldersSection);

        this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // 4. Layout controls
        this._lockItem = new PopupMenu.PopupSwitchMenuItem('Lock Folder Positions', this._store.locked);
        this._lockItem.connect('toggled', (_item, state) => {
            this._store.locked = state;
            this._store.save();
        });
        this._indicator.menu.addMenuItem(this._lockItem);

        this._visItem = new PopupMenu.PopupSwitchMenuItem('Show Desktop Folders', true);
        this._visItem.connect('toggled', (_item, state) => {
            this._visible = state;
            if (this._layer)
                this._layer.visible = state;
        });
        this._indicator.menu.addMenuItem(this._visItem);

        const resetItem = new PopupMenu.PopupMenuItem('Reset Positions');
        resetItem.connect('activate', () => {
            this._store.resetPositions(Main.layoutManager.primaryMonitor);
            this._syncWidgets();
        });
        this._indicator.menu.addMenuItem(resetItem);

        const prefsItem = new PopupMenu.PopupMenuItem('Extension Settings…');
        prefsItem.connect('activate', () => {
            this._indicator.menu.close();
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                try {
                    this.openPreferences();
                } catch (err) {
                    console.error('[DesktopAppFolders] Could not open preferences:', err);
                }
                return GLib.SOURCE_REMOVE;
            });
        });
        this._indicator.menu.addMenuItem(prefsItem);

        Main.panel.addToStatusArea('desktop-app-folders', this._indicator);
        this._rebuildFoldersMenuSection();
    }

    _rebuildFoldersMenuSection() {
        if (!this._foldersSection)
            return;
        this._foldersSection.removeAll();

        if (!this._store.folders.length) {
            const empty = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
            empty.add_child(new St.Label({
                text: 'No folders yet — create one above',
                style_class: 'daf-menu-empty',
            }));
            this._foldersSection.addMenuItem(empty);
            return;
        }

        for (const folder of this._store.folders) {
            const rowItem = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
            const row = new St.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                style_class: 'daf-menu-folder-row',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });

            const openBtn = new St.Button({
                style_class: 'daf-menu-folder-open',
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
            });
            const openInner = new St.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                style: 'spacing: 8px;',
                y_align: Clutter.ActorAlign.CENTER,
            });
            const preset = DROPLET_PRESETS[folder.color] ?? DROPLET_PRESETS.crystal;
            openInner.add_child(new St.Widget({
                style_class: 'daf-menu-color-dot',
                style: `background-color: ${preset.swatch};`,
                y_align: Clutter.ActorAlign.CENTER,
            }));
            openInner.add_child(new St.Label({
                text: folder.name,
                style_class: 'daf-menu-folder-name',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            }));
            openInner.add_child(new St.Label({
                text: `${folder.items.length}`,
                style_class: 'daf-menu-folder-count',
                y_align: Clutter.ActorAlign.CENTER,
            }));
            openBtn.set_child(openInner);
            openBtn.connect('clicked', () => {
                this._indicator.menu.close();
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    this._overlay?.openFolder(folder.id, this._widgets.get(folder.id));
                    return GLib.SOURCE_REMOVE;
                });
            });
            row.add_child(openBtn);

            const addBtn = new St.Button({
                style_class: 'daf-menu-row-action',
                child: new St.Icon({icon_name: 'list-add-symbolic', icon_size: 14}),
            });
            addBtn.connect('clicked', () => {
                this._indicator.menu.close();
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    this._overlay?.openFolderPicker(folder.id, this._widgets.get(folder.id));
                    return GLib.SOURCE_REMOVE;
                });
            });
            row.add_child(addBtn);

            const delBtn = new St.Button({
                style_class: 'daf-menu-row-action daf-danger',
                child: new St.Icon({icon_name: 'user-trash-symbolic', icon_size: 14}),
            });
            delBtn.connect('clicked', () => {
                this._store.deleteFolder(folder.id);
                this._syncWidgets();
                this._rebuildFoldersMenuSection();
            });
            row.add_child(delBtn);

            rowItem.add_child(row);
            this._foldersSection.addMenuItem(rowItem);
        }
    }

    /**
     * Keep our folder droplet layer strictly ABOVE DING's Meta.WindowType.DESKTOP
     * transparent canvas (so clicks and drags work seamlessly!) and strictly BELOW
     * every normal application window.
     */
    _restackLayer() {
        if (!this._layer || this._layer.get_parent() !== global.window_group)
            return;
        try {
            const actors = global.window_group.get_children();
            let highestDesktop = null;
            let lowestNormal = null;
            for (const actor of actors) {
                if (actor === this._layer)
                    continue;
                const meta = actor.meta_window ?? null;
                if (!meta)
                    continue;
                const type = meta.get_window_type();
                if (type === Meta.WindowType.DESKTOP) {
                    highestDesktop = actor;
                } else if (actor.visible && type !== Meta.WindowType.DESKTOP && !lowestNormal) {
                    lowestNormal = actor;
                }
            }
            if (highestDesktop)
                global.window_group.set_child_above_sibling(this._layer, highestDesktop);
            else if (lowestNormal)
                global.window_group.set_child_below_sibling(this._layer, lowestNormal);
            else
                global.window_group.set_child_above_sibling(this._layer, null);
        } catch (err) {
            console.warn('[DesktopAppFolders] Restack skipped:', err);
        }
    }

    _setLayerDimmed(dimmed) {
        if (!this._layer || this._layer.is_destroyed?.())
            return;
        this._layer.ease({
            opacity: dimmed ? 112 : 255,
            duration: dimmed ? 190 : 210,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    _syncWidgets() {
        if (!this._layer)
            return;
        const alive = new Set();
        for (const folder of this._store.folders) {
            alive.add(folder.id);
            const existing = this._widgets.get(folder.id);
            if (existing) {
                existing.sync(folder);
            } else {
                const widget = new FolderWidget(folder, {
                    isLocked: () => Boolean(this._store?.locked),
                    getOtherFolders: selfId => this._store.folders.filter(f => f.id !== selfId),
                    onMoved: (id, x, y) => this._store.setPosition(id, x, y),
                    onOpen: w => this._overlay.toggleOrSwitchFolder(w.folder.id, w),
                    onContextMenu: (w, sx, sy) => this._overlay.showFolderContextMenu(w, sx, sy),
                });
                this._widgets.set(folder.id, widget);
                this._layer.add_child(widget);
            }
        }
        for (const [id, widget] of this._widgets.entries()) {
            if (!alive.has(id)) {
                widget.destroy();
                this._widgets.delete(id);
            }
        }
        if (this._lockItem)
            this._lockItem.setToggleState(Boolean(this._store.locked));
        if (this._indicator?.menu?.isOpen)
            this._rebuildFoldersMenuSection();
    }

    _findDropletAt(sx, sy) {
        if (!this._visible)
            return null;
        const children = this._layer?.get_children() ?? [];
        for (let i = children.length - 1; i >= 0; i--) {
            const w = children[i];
            if (w.containsStagePoint?.(sx, sy))
                return w;
        }
        return null;
    }

    disable() {
        this._overlay?.destroy();
        this._overlay = null;

        for (const [obj, id] of this._signals ?? []) {
            try {
                obj.disconnect(id);
            } catch {
                // ignore
            }
        }
        this._signals = [];

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
        this._foldersSection = null;
        this._lockItem = null;
        this._visItem = null;

        for (const widget of this._widgets?.values() ?? [])
            widget.destroy();
        this._widgets?.clear();

        if (this._layer) {
            this._layer.destroy();
            this._layer = null;
        }

        this._store?.destroy();
        this._store = null;
    }
}
