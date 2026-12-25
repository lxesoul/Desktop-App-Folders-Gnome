import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DROPLET_PRESETS, paintWaterDroplet} from './glassPainter.js';
import {DEFAULT_TILE_SIZE, findFreeSpot, IDLE_MOTIONS, launchItem, listInstalledApps, MOTION_PRESETS, resolveItem} from './store.js';

const EXPANDED_W = 592;
const EXPANDED_H = 540;
const EXPANDED_H_EDIT = 626;
const EXPANDED_PAD = 18;

const DRAWER_W = 900;
const DRAWER_H = 298;
const DRAWER_PAD = 16;

/**
 * Flagship thick-glass water-droplet OverlayManager.
 * - Non-blocking global.stage 'captured-event' ALWAYS returns EVENT_PROPAGATE
 *   so outside-click dismissal works everywhere (wallpaper, dock, top bar, apps, touch)
 *   AND clicking another desktop droplet immediately closes the current folder and opens it.
 */
export class OverlayManager {
    constructor(store, callbacks) {
        this._store = store;
        this._cb = callbacks;

        this._scrim = null;
        this._expanded = null;
        this._expandedFolderId = null;
        this._expandedMode = 'grid'; // 'grid' | 'picker'
        this._editMode = false;
        this._showStyleBar = false;
        this._renaming = false;

        this._drawer = null;
        this._contextMenu = null;
        this._dragGhost = null;
        this._dragState = null;
        this._outsideStageId = 0;
        this._dragStageId = 0;
        this._idleIds = [];
        this._hoveredDroplet = null;
        this._hoveredTile = null;
        this._expandedTiles = [];
        this._appsCache = null;
    }

    _defer(fn) {
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._idleIds = this._idleIds.filter(x => x !== id);
            try {
                fn();
            } catch (err) {
                console.error('[DesktopAppFolders] Action error:', err);
            }
            return GLib.SOURCE_REMOVE;
        });
        this._idleIds.push(id);
    }

    /**
     * Debounced button binder — fires reliably once per mouse click,
     * trackpad tap-to-click, or keyboard activation.
     */
    _bindBtn(btn, action) {
        let lastFireMs = 0;
        const fireOnce = () => {
            const now = GLib.get_monotonic_time() / 1000;
            if (now - lastFireMs < 150)
                return;
            lastFireMs = now;
            this._defer(action);
        };
        btn.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            this._endAppDrag();
            return Clutter.EVENT_STOP;
        });
        btn.connect('button-release-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            fireOnce();
            return Clutter.EVENT_STOP;
        });
        btn.connect('clicked', () => fireOnce());
    }

    _pointInActor(actor, sx, sy) {
        if (!actor || actor.is_destroyed?.() || !actor.visible)
            return false;
        const [ax, ay] = actor.get_transformed_position();
        const [aw, ah] = actor.get_transformed_size();
        return sx >= ax && sx <= ax + aw && sy >= ay && sy <= ay + ah;
    }

    /**
     * Purely visual non-reactive scrim behind expanded folder (never steals clicks
     * from other desktop folders, dock, or top bar!).
     */
    _syncScrim(show, alphaStyle = 'rgba(4, 7, 14, 0.24)') {
        if (!show) {
            if (this._scrim) {
                const s = this._scrim;
                this._scrim = null;
                s.ease({
                    opacity: 0,
                    duration: 160,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    onComplete: () => {
                        if (!s.is_destroyed?.())
                            s.destroy();
                    },
                });
            }
            return;
        }
        if (!this._scrim) {
            this._scrim = new St.Widget({
                style_class: 'daf-scrim',
                reactive: false,
                can_focus: false,
                x: 0,
                y: 0,
                width: global.stage.width,
                height: global.stage.height,
                opacity: 0,
            });
            Main.layoutManager.uiGroup.add_child(this._scrim);
        }
        this._scrim.set_position(0, 0);
        this._scrim.set_size(global.stage.width, global.stage.height);
        this._scrim.set_style(`background-color: ${alphaStyle};`);
        this._scrim.ease({
            opacity: 255,
            duration: 190,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    /**
     * Single non-swallowing global.stage 'captured-event' watcher.
     * - ALWAYS returns Clutter.EVENT_PROPAGATE (zero risk of freezing mouse/apps).
     * - Closes context menus, App Drawer, or open folders on ANY outside click/touch.
     * - Lets clicks on ANOTHER desktop folder droplet pass right through to FolderWidget,
     *   which calls toggleOrSwitchFolder() to close the current folder and open the new one!
     */
    _ensureOutsideListener() {
        if (this._outsideStageId)
            return;
        this._outsideStageId = global.stage.connect('captured-event', (_stage, event) => {
            if (!this._expanded && !this._drawer && !this._contextMenu) {
                this._disconnectOutsideIfIdle();
                return Clutter.EVENT_PROPAGATE;
            }
            const type = event.type();

            if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
                this._defer(() => {
                    if (this._contextMenu) {
                        this.closeContextMenu();
                        return;
                    }
                    if (this._renaming) {
                        this._renaming = false;
                        this._refreshExpanded();
                        return;
                    }
                    if (this._expandedMode === 'picker') {
                        this._expandedMode = 'grid';
                        this._refreshExpanded();
                        return;
                    }
                    if (this._editMode) {
                        this._editMode = false;
                        this._refreshExpanded();
                        return;
                    }
                    this.closeAll();
                });
                return Clutter.EVENT_PROPAGATE;
            }

            if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN)
                return Clutter.EVENT_PROPAGATE;

            const [sx, sy] = event.get_coords();

            // Inside active context menu -> let menu button handle it
            if (this._contextMenu && this._pointInActor(this._contextMenu, sx, sy))
                return Clutter.EVENT_PROPAGATE;

            // Inside expanded folder or drawer -> close any stray context menu only
            const inExpanded = this._expanded && this._pointInActor(this._expanded, sx, sy);
            const inDrawer = this._drawer && this._pointInActor(this._drawer, sx, sy);
            if (inExpanded || inDrawer) {
                if (this._contextMenu)
                    this._defer(() => this.closeContextMenu());
                return Clutter.EVENT_PROPAGATE;
            }

            // Clicking directly on a desktop folder droplet: close context menu if open,
            // and let FolderWidget's release handler switch/toggle cleanly (so dragging still works!)
            const hitDroplet = this._cb.findDropletAt(sx, sy);
            if (hitDroplet) {
                if (this._contextMenu)
                    this._defer(() => this.closeContextMenu());
                return Clutter.EVENT_PROPAGATE;
            }

            // Clicked anywhere else (wallpaper, dock, top bar, another app window) -> close all!
            this._defer(() => this.closeAll());
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _disconnectOutsideIfIdle() {
        if (this._expanded || this._drawer || this._contextMenu)
            return;
        if (this._outsideStageId) {
            try {
                global.stage.disconnect(this._outsideStageId);
            } catch {
                // ignore
            }
            this._outsideStageId = 0;
        }
        this._syncScrim(false);
        this._cb.setLayerDimmed?.(false);
    }

    _makeDropletShell(width, height, pad, colorName, radius, expanded = true) {
        const shell = new St.Widget({
            style_class: 'daf-expanded-shell',
            reactive: true,
            can_focus: false,
            width,
            height,
        });
        shell.set_pivot_point(0.5, 0.5);

        const canvas = new St.DrawingArea({
            reactive: false,
            width,
            height,
        });
        canvas._colorName = colorName;
        canvas.connect('repaint', area => {
            const [w, h] = area.get_surface_size();
            const cr = area.get_context();
            try {
                paintWaterDroplet(cr, w, h, area._colorName, {
                    pad,
                    radius,
                    expanded,
                });
            } finally {
                cr.$dispose?.();
            }
        });
        shell.add_child(canvas);

        // Stop clicks on empty glass only (never interfere with child buttons!)
        shell.connect('button-press-event', (_actor, event) => (
            event.get_source() === shell ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE
        ));

        return {shell, canvas};
    }

    _expandedHeight() {
        if (this._expandedMode === 'grid' && this._editMode)
            return EXPANDED_H_EDIT;
        if (this._expandedMode === 'grid' && this._showStyleBar)
            return EXPANDED_H_EDIT;
        return EXPANDED_H;
    }

    // ------------------------------------------------------------------
    // Open / Toggle / Switch / Close Expanded Folder
    // ------------------------------------------------------------------
    toggleOrSwitchFolder(folderId, sourceWidget = null) {
        if (this._expanded && this._expandedFolderId === folderId) {
            this.closeExpanded();
            return;
        }
        this.openFolder(folderId, sourceWidget, 'grid');
    }

    openFolder(folderId, sourceWidget = null, startMode = 'grid') {
        this._endAppDrag();
        this.closeDrawer();
        this.closeContextMenu();

        const folder = this._store.get(folderId);
        if (!folder)
            return;

        // Smoothly close previous folder when switching directly from another droplet
        const prevShell = this._expanded;
        const prevFolder = this._expandedFolderId ? this._store.get(this._expandedFolderId) : null;
        const prevWidget = this._expandedFolderId ? this._cb.getDropletById(this._expandedFolderId) : null;
        if (prevShell) {
            this._expanded = null;
            this._animateCloseShell(prevShell, prevFolder?.motion ?? 'float', prevWidget, true);
        }

        this._expandedFolderId = folderId;
        this._expandedMode = startMode === 'picker' ? 'picker' : 'grid';
        this._editMode = false;
        this._showStyleBar = false;
        this._renaming = false;

        this._syncScrim(true, 'rgba(4, 7, 14, 0.24)');
        this._cb.setLayerDimmed?.(true);
        this._ensureOutsideListener();
        this._refreshExpanded(sourceWidget, 0, true);
    }

    openFolderPicker(folderId, sourceWidget = null) {
        this.openFolder(folderId, sourceWidget, 'picker');
    }

    _playOpenAnimation(shell, motion, sourceWidget, switchDir = 0, cardH = EXPANDED_H) {
        shell.remove_all_transitions();
        shell.set_rotation_angle(Clutter.RotateAxis.Z_AXIS, 0);
        shell.set_translation(0, 0, 0);
        shell.set_scale(1.0, 1.0);

        if (switchDir !== 0) {
            shell.set_opacity(0);
            shell.set_translation(switchDir * 42, 0, 0);
            shell.set_scale(0.95, 0.95);
            shell.ease({
                opacity: 255,
                translation_x: 0,
                scale_x: 1.0,
                scale_y: 1.0,
                duration: 210,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
            return;
        }

        const originDx = sourceWidget ? sourceWidget.getCenterStagePos().x - (shell.x + EXPANDED_W / 2) : 0;
        const originDy = sourceWidget ? sourceWidget.getCenterStagePos().y - (shell.y + cardH / 2) : 0;

        if (motion === 'ripple') {
            shell.set_opacity(0);
            shell.set_scale(sourceWidget ? 0.44 : 0.78, sourceWidget ? 0.34 : 0.68);
            shell.set_translation(originDx, originDy, 0);
            shell.ease({
                opacity: 255,
                scale_x: 1.06,
                scale_y: 0.94,
                translation_x: 0,
                translation_y: 0,
                duration: 185,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (shell.is_destroyed?.())
                        return;
                    shell.ease({
                        scale_x: 0.985,
                        scale_y: 1.02,
                        duration: 95,
                        mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
                        onComplete: () => {
                            if (!shell.is_destroyed?.()) {
                                shell.ease({
                                    scale_x: 1.0,
                                    scale_y: 1.0,
                                    duration: 110,
                                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                                });
                            }
                        },
                    });
                },
            });
        } else if (motion === 'float') {
            shell.set_opacity(0);
            shell.set_translation(0, 48, 0);
            shell.set_scale(0.94, 0.94);
            shell.ease({
                opacity: 255,
                translation_y: 0,
                scale_x: 1.0,
                scale_y: 1.0,
                duration: 280,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        } else if (motion === 'bloom') {
            shell.set_opacity(0);
            shell.set_scale(0.84, 0.84);
            shell.ease({
                opacity: 255,
                scale_x: 1.03,
                scale_y: 1.03,
                duration: 210,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
                onComplete: () => {
                    if (!shell.is_destroyed?.()) {
                        shell.ease({
                            scale_x: 1.0,
                            scale_y: 1.0,
                            duration: 140,
                            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                        });
                    }
                },
            });
        } else if (motion === 'tilt') {
            shell.set_opacity(0);
            shell.set_scale(sourceWidget ? 0.44 : 0.72, sourceWidget ? 0.44 : 0.72);
            shell.set_translation(originDx, originDy, 0);
            shell.set_rotation_angle(Clutter.RotateAxis.Z_AXIS, -8);
            shell.ease({
                opacity: 255,
                scale_x: 1.0,
                scale_y: 1.0,
                translation_x: 0,
                translation_y: 0,
                rotation_angle_z: 0,
                duration: 290,
                mode: Clutter.AnimationMode.EASE_OUT_BACK,
            });
        } else if (motion === 'bounce') {
            shell.set_opacity(0);
            shell.set_translation(0, -44, 0);
            shell.set_scale(0.92, 0.92);
            shell.ease({
                opacity: 255,
                translation_y: 0,
                scale_x: 1.0,
                scale_y: 1.0,
                duration: 420,
                mode: Clutter.AnimationMode.EASE_OUT_BOUNCE,
            });
        } else {
            shell.set_opacity(0);
            shell.set_scale(sourceWidget ? 0.36 : 0.86, sourceWidget ? 0.36 : 0.86);
            shell.set_translation(originDx, originDy, 0);
            shell.ease({
                opacity: 255,
                scale_x: 1.0,
                scale_y: 1.0,
                translation_x: 0,
                translation_y: 0,
                duration: 250,
                mode: Clutter.AnimationMode.EASE_OUT_BACK,
            });
        }
    }

    _animateCloseShell(shell, motion, targetWidget, fast = false) {
        const [, curH] = shell.get_size();
        const originDx = targetWidget ? targetWidget.getCenterStagePos().x - (shell.x + EXPANDED_W / 2) : 0;
        const originDy = targetWidget ? targetWidget.getCenterStagePos().y - (shell.y + (curH || EXPANDED_H) / 2) : 0;
        const dur = fast ? 140 : 190;
        const done = () => {
            if (!shell.is_destroyed?.())
                shell.destroy();
        };

        if (fast) {
            shell.ease({opacity: 0, scale_x: 0.92, scale_y: 0.92, duration: dur, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: done});
            return;
        }
        if (motion === 'float') {
            shell.ease({opacity: 0, translation_y: 44, scale_x: 0.94, scale_y: 0.94, duration: dur, mode: Clutter.AnimationMode.EASE_IN_CUBIC, onComplete: done});
        } else if (motion === 'bloom') {
            shell.ease({opacity: 0, scale_x: 1.08, scale_y: 1.08, duration: dur, mode: Clutter.AnimationMode.EASE_OUT_QUAD, onComplete: done});
        } else if (motion === 'tilt') {
            shell.ease({opacity: 0, scale_x: 0.45, scale_y: 0.45, translation_x: originDx, translation_y: originDy, rotation_angle_z: 6, duration: dur, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: done});
        } else if (motion === 'ripple') {
            shell.ease({opacity: 0, scale_x: targetWidget ? 0.36 : 0.82, scale_y: targetWidget ? 0.44 : 0.76, translation_x: originDx, translation_y: originDy, duration: dur, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: done});
        } else if (motion === 'bounce') {
            shell.ease({opacity: 0, translation_y: -34, scale_x: 0.88, scale_y: 0.88, duration: dur, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: done});
        } else {
            shell.ease({opacity: 0, scale_x: targetWidget ? 0.34 : 0.84, scale_y: targetWidget ? 0.34 : 0.84, translation_x: originDx, translation_y: originDy, duration: dur, mode: Clutter.AnimationMode.EASE_IN_QUAD, onComplete: done});
        }
    }

    closeExpanded() {
        this._endAppDrag();
        this.closeContextMenu();
        if (this._expanded) {
            const w = this._expanded;
            const folder = this._store.get(this._expandedFolderId);
            const targetWidget = this._expandedFolderId ? this._cb.getDropletById(this._expandedFolderId) : null;
            const motion = folder?.motion ?? 'float';
            this._expanded = null;
            this._expandedFolderId = null;
            this._animateCloseShell(w, motion, targetWidget);
        }
        this._disconnectOutsideIfIdle();
    }

    _refreshExpanded(sourceWidget = null, switchDir = 0, forceOpenAnim = false) {
        const folder = this._store.get(this._expandedFolderId);
        if (!folder) {
            this.closeExpanded();
            return;
        }
        const m = Main.layoutManager.primaryMonitor ?? {x: 0, y: 0, width: global.stage.width || 1920, height: global.stage.height || 1080};
        const isFirstOpen = forceOpenAnim || !this._expanded;
        if (this._expanded) {
            this._expanded.destroy();
            this._expanded = null;
        }

        const cardH = Math.min(this._expandedHeight(), m.height - 96);
        const {shell} = this._makeDropletShell(EXPANDED_W, cardH, EXPANDED_PAD, folder.color, 44, true);
        shell.set_position(
            Math.round(m.x + (m.width - EXPANDED_W) / 2),
            Math.round(m.y + Math.max(40, (m.height - cardH) / 2 - 14))
        );

        const content = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'daf-expanded-content',
            x: EXPANDED_PAD,
            y: EXPANDED_PAD,
            width: EXPANDED_W - EXPANDED_PAD * 2,
            height: cardH - EXPANDED_PAD * 2,
        });
        shell.add_child(content);

        // Clean symmetric header bar
        const header = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'daf-header-bar',
            y_align: Clutter.ActorAlign.CENTER,
        });
        content.add_child(header);

        const drawerBtn = new St.Button({
            style_class: 'daf-glass-icon-btn',
            can_focus: false,
            child: new St.Icon({icon_name: 'view-app-grid-symbolic', icon_size: 16}),
        });
        this._bindBtn(drawerBtn, () => this.openDrawer());
        header.add_child(drawerBtn);

        const titleWrap = new St.Bin({
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
        if (this._renaming) {
            const entry = new St.Entry({
                style_class: 'daf-title-entry',
                text: folder.name,
                can_focus: true,
            });
            const commit = () => {
                const text = entry.get_text().trim();
                this._renaming = false;
                if (text) {
                    this._store.renameFolder(folder.id, text);
                    this._cb.onStoreChanged();
                }
                this._defer(() => this._refreshExpanded());
            };
            entry.clutter_text.connect('activate', commit);
            entry.clutter_text.connect('key-press-event', (_a, e) => {
                if (e.get_key_symbol() === Clutter.KEY_Escape) {
                    this._renaming = false;
                    this._defer(() => this._refreshExpanded());
                    return Clutter.EVENT_STOP;
                }
                return Clutter.EVENT_PROPAGATE;
            });
            titleWrap.set_child(entry);
            global.stage.set_key_focus(entry);
        } else {
            const titleBtn = new St.Button({
                style_class: 'daf-title-btn',
                can_focus: false,
            });
            const titleRow = new St.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                style: 'spacing: 8px;',
                y_align: Clutter.ActorAlign.CENTER,
            });
            titleRow.add_child(new St.Label({style_class: 'daf-title-label', text: folder.name, y_align: Clutter.ActorAlign.CENTER}));
            titleRow.add_child(new St.Label({style_class: 'daf-title-count-pill', text: `${folder.items.length}`, y_align: Clutter.ActorAlign.CENTER}));
            titleBtn.set_child(titleRow);
            this._bindBtn(titleBtn, () => {
                this._renaming = true;
                this._refreshExpanded();
            });
            titleWrap.set_child(titleBtn);
        }
        header.add_child(titleWrap);

        const editBtn = new St.Button({
            style_class: this._editMode ? 'daf-glass-icon-btn daf-active' : 'daf-glass-icon-btn',
            can_focus: false,
            child: new St.Icon({icon_name: 'document-edit-symbolic', icon_size: 15}),
        });
        this._bindBtn(editBtn, () => {
            this._editMode = !this._editMode;
            if (this._editMode)
                this._showStyleBar = false;
            this._refreshExpanded();
        });
        header.add_child(editBtn);

        const styleBtn = new St.Button({
            style_class: this._showStyleBar ? 'daf-glass-icon-btn daf-active' : 'daf-glass-icon-btn',
            can_focus: false,
            child: new St.Icon({icon_name: 'view-more-symbolic', icon_size: 16}),
        });
        this._bindBtn(styleBtn, () => {
            this._showStyleBar = !this._showStyleBar;
            if (this._showStyleBar)
                this._editMode = false;
            this._refreshExpanded();
        });
        header.add_child(styleBtn);

        const closeBtn = new St.Button({
            style_class: 'daf-glass-icon-btn',
            can_focus: false,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 15}),
        });
        this._bindBtn(closeBtn, () => this.closeExpanded());
        header.add_child(closeBtn);

        // Collapsible thick-glass style/options strip
        if (this._showStyleBar)
            content.add_child(this._buildStyleBar(folder));

        // Main body: app grid or inline search picker
        if (this._expandedMode === 'picker')
            content.add_child(this._buildInlinePicker(folder));
        else
            content.add_child(this._buildExpandedGrid(folder));

        // Edit mode controls: crisp hint + Motion & Idle segmented tray
        if (this._editMode && this._expandedMode === 'grid') {
            content.add_child(new St.Label({
                style_class: 'daf-hint-text',
                text: 'Tap − to remove  •  Drag to reorder or drop onto another folder',
                x_align: Clutter.ActorAlign.CENTER,
            }));
            content.add_child(this._buildMotionBar(folder));
        }

        // Sleek bottom folder switcher pills/dots
        if (this._store.folders.length >= 2 && this._expandedMode === 'grid') {
            const dots = new St.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                style_class: 'daf-pager-bar',
                x_align: Clutter.ActorAlign.CENTER,
            });
            const curIdx = this._store.folders.findIndex(x => x.id === folder.id);
            this._store.folders.forEach((f, idx) => {
                const isActive = f.id === folder.id;
                const dot = new St.Button({
                    style_class: isActive ? 'daf-dot daf-active' : 'daf-dot',
                    can_focus: false,
                });
                const preset = DROPLET_PRESETS[f.color] ?? DROPLET_PRESETS.crystal;
                if (!isActive)
                    dot.set_style(`background-color: ${preset.swatch}; opacity: 0.65;`);
                this._bindBtn(dot, () => {
                    if (isActive)
                        return;
                    const dir = idx > curIdx ? 1 : -1;
                    this._expandedFolderId = f.id;
                    this._refreshExpanded(null, dir);
                });
                dots.add_child(dot);
            });
            content.add_child(dots);
        }

        this._expanded = shell;
        Main.layoutManager.uiGroup.add_child(shell);
        if (this._scrim && this._scrim.get_parent() === Main.layoutManager.uiGroup)
            Main.layoutManager.uiGroup.set_child_above_sibling(shell, this._scrim);

        if (isFirstOpen || switchDir !== 0) {
            this._playOpenAnimation(shell, folder.motion ?? 'float', sourceWidget, switchDir, cardH);
            if (isFirstOpen && this._expandedMode === 'grid') {
                this._expandedTiles.forEach((tile, i) => {
                    if (!tile || tile.is_destroyed?.())
                        return;
                    tile.set_pivot_point(0.5, 0.5);
                    tile.set_opacity(0);
                    tile.set_scale(0.84, 0.84);
                    tile.ease({
                        opacity: 255,
                        scale_x: 1.0,
                        scale_y: 1.0,
                        delay: Math.min(200, 45 + i * 24),
                        duration: 210,
                        mode: Clutter.AnimationMode.EASE_OUT_BACK,
                    });
                });
            }
        }
    }

    _buildMotionBar(folder) {
        const bar = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'daf-motion-bar',
        });

        const openRow = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style: 'spacing: 5px;',
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.CENTER,
        });
        openRow.add_child(new St.Label({
            text: 'Motion',
            style_class: 'daf-motion-row-label',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        const curMotion = folder.motion ?? 'float';
        for (const m of MOTION_PRESETS) {
            const btn = new St.Button({
                style_class: m.id === curMotion ? 'daf-motion-pill daf-primary' : 'daf-motion-pill',
                label: m.label,
                can_focus: false,
            });
            this._bindBtn(btn, () => {
                this._store.setStyle(folder.id, {motion: m.id});
                this._cb.onStoreChanged();
                this._refreshExpanded();
                if (this._expanded)
                    this._playOpenAnimation(this._expanded, m.id, null, 0, this._expandedHeight());
            });
            openRow.add_child(btn);
        }
        bar.add_child(openRow);

        const idleRow = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style: 'spacing: 5px;',
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.CENTER,
        });
        idleRow.add_child(new St.Label({
            text: 'Idle',
            style_class: 'daf-motion-row-label',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        const curIdle = folder.idle_motion ?? 'float';
        for (const m of IDLE_MOTIONS) {
            const btn = new St.Button({
                style_class: m.id === curIdle ? 'daf-motion-pill daf-primary' : 'daf-motion-pill',
                label: m.label,
                can_focus: false,
            });
            this._bindBtn(btn, () => {
                this._store.setStyle(folder.id, {idle_motion: m.id});
                this._cb.onStoreChanged();
                this._refreshExpanded();
            });
            idleRow.add_child(btn);
        }
        bar.add_child(idleRow);
        return bar;
    }

    _buildStyleBar(folder) {
        const bar = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'daf-style-bar',
        });

        const swatches = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style: 'spacing: 9px;',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        swatches.add_child(new St.Label({
            text: 'Tint',
            style_class: 'daf-motion-row-label',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        for (const [key, preset] of Object.entries(DROPLET_PRESETS)) {
            const b = new St.Button({
                style_class: key === folder.color ? 'daf-swatch daf-selected' : 'daf-swatch',
                style: `background-color: ${preset.swatch}; width: 26px; height: 26px; border-radius: 999px;`,
                can_focus: false,
            });
            this._bindBtn(b, () => {
                this._store.setStyle(folder.id, {color: key});
                this._cb.onStoreChanged();
                this._refreshExpanded();
            });
            swatches.add_child(b);
        }
        bar.add_child(swatches);

        const row = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style: 'spacing: 6px; padding-top: 4px;',
            x_align: Clutter.ActorAlign.CENTER,
        });
        for (const [mode, label] of [['2x2', '4'], ['3x2', '6'], ['3x3', '9']]) {
            const b = new St.Button({
                style_class: folder.grid_mode === mode ? 'daf-pill-btn daf-primary' : 'daf-pill-btn',
                label: `${label} icons`,
                can_focus: false,
            });
            this._bindBtn(b, () => {
                this._store.setStyle(folder.id, {grid_mode: mode});
                this._cb.onStoreChanged();
                this._refreshExpanded();
            });
            row.add_child(b);
        }
        for (const [sz, label] of [[156, 'M'], [172, 'L'], [204, 'XL']]) {
            const b = new St.Button({
                style_class: Math.abs((folder.size ?? 172) - sz) < 8 ? 'daf-pill-btn daf-primary' : 'daf-pill-btn',
                label,
                can_focus: false,
            });
            this._bindBtn(b, () => {
                this._store.setStyle(folder.id, {size: sz});
                this._store.resolveAllOverlaps(Main.layoutManager.primaryMonitor);
                this._cb.onStoreChanged();
                this._refreshExpanded();
            });
            row.add_child(b);
        }
        const del = new St.Button({
            style_class: 'daf-pill-btn daf-danger-pill',
            label: 'Delete',
            can_focus: false,
        });
        this._bindBtn(del, () => {
            this._store.deleteFolder(folder.id);
            this._cb.onStoreChanged();
            this.closeExpanded();
        });
        row.add_child(del);
        bar.add_child(row);
        return bar;
    }

    _buildExpandedGrid(folder) {
        const scroll = new St.ScrollView({
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
        });

        const gridBox = new St.Widget({
            x_expand: true,
            layout_manager: new Clutter.GridLayout({
                column_spacing: 10,
                row_spacing: 10,
                column_homogeneous: true,
            }),
        });
        const grid = gridBox.get_layout_manager();
        const cols = 4;
        this._expandedTiles = [];

        folder.items.forEach((entry, idx) => {
            const resolved = resolveItem(entry);
            const tile = this._createExpandedTile(folder, resolved);
            this._expandedTiles.push(tile);
            grid.attach(tile, idx % cols, Math.floor(idx / cols), 1, 1);
        });

        // Matching '+' tile with exact same 68x64 iconWrap geometry
        const addIdx = folder.items.length;
        const addBtn = new St.Button({
            style_class: 'daf-app-tile',
            reactive: true,
            can_focus: false,
            x_align: Clutter.ActorAlign.FILL,
        });
        const addInner = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
        });
        const addIconWrap = new St.Widget({width: 72, height: 64, x_align: Clutter.ActorAlign.CENTER});
        const well = new St.Bin({
            style_class: 'daf-add-tile-well',
            x: 8,
            y: 4,
            width: 56,
            height: 56,
            child: new St.Icon({icon_name: 'list-add-symbolic', icon_size: 24}),
        });
        addIconWrap.add_child(well);
        addInner.add_child(addIconWrap);
        addInner.add_child(new St.Label({style_class: 'daf-app-label', text: 'Add'}));
        addBtn.set_child(addInner);
        this._bindBtn(addBtn, () => {
            this._expandedMode = 'picker';
            this._refreshExpanded();
        });
        grid.attach(addBtn, addIdx % cols, Math.floor(addIdx / cols), 1, 1);

        const wrap = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        wrap.add_child(gridBox);
        scroll.set_child(wrap);
        return scroll;
    }

    _createExpandedTile(folder, item) {
        const tile = new St.Button({
            style_class: this._editMode ? 'daf-app-tile daf-edit-tile' : 'daf-app-tile',
            reactive: true,
            can_focus: false,
            x_expand: true,
        });
        const inner = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
        });

        // FixedLayout 72x64 icon wrapper pins the red '-' badge cleanly at the TOP-RIGHT CORNER
        // of the app icon — never covering the icon face!
        const iconWrap = new St.Widget({
            width: 72,
            height: 64,
            x_align: Clutter.ActorAlign.CENTER,
        });
        const iconWidget = item.gicon
            ? new St.Icon({gicon: item.gicon, icon_size: 56, x: 8, y: 4})
            : new St.Icon({icon_name: 'application-x-executable-symbolic', icon_size: 48, x: 12, y: 8});
        iconWrap.add_child(iconWidget);

        if (this._editMode) {
            const rm = new St.Button({
                style_class: 'daf-remove-badge',
                label: '−',
                can_focus: false,
                x: 50,
                y: 0,
                width: 22,
                height: 22,
            });
            this._bindBtn(rm, () => {
                this._store.removeItem(folder.id, item.kind, item.ref);
                this._cb.onStoreChanged();
                this._refreshExpanded();
            });
            iconWrap.add_child(rm);
        }

        inner.add_child(iconWrap);

        const lbl = new St.Label({
            style_class: 'daf-app-label',
            text: item.name,
            x_align: Clutter.ActorAlign.CENTER,
        });
        lbl.clutter_text.set_line_wrap(true);
        lbl.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
        lbl.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        lbl.set_width(108);
        inner.add_child(lbl);

        tile.set_child(inner);

        tile.connect('button-press-event', (_a, event) => {
            // Let the corner '-' remove badge handle its own clicks cleanly
            const src = event.get_source();
            if (src && src.has_style_class_name?.('daf-remove-badge'))
                return Clutter.EVENT_PROPAGATE;
            const btn = event.get_button();
            if (btn === Clutter.BUTTON_SECONDARY) {
                const [sx, sy] = event.get_coords();
                this._showItemContextMenu(folder, item, sx, sy);
                return Clutter.EVENT_STOP;
            }
            if (btn !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            const [sx, sy] = event.get_coords();
            this._beginAppDrag({
                source: 'folder',
                srcFolderId: folder.id,
                item,
                startX: sx,
                startY: sy,
                onClick: () => {
                    if (this._editMode)
                        return;
                    if (launchItem(item)) {
                        const mods = event.get_state();
                        if (!(mods & (Clutter.ModifierType.SHIFT_MASK | Clutter.ModifierType.CONTROL_MASK)))
                            this.closeExpanded();
                    }
                },
            });
            return Clutter.EVENT_STOP;
        });

        tile._itemRef = item;
        tile._tileBtn = tile;
        return tile;
    }

    _buildInlinePicker(folder) {
        this._appsCache = listInstalledApps();
        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style: 'spacing: 10px;',
            x_expand: true,
            y_expand: true,
        });

        const topRow = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style: 'spacing: 8px;',
        });
        const search = new St.Entry({
            style_class: 'daf-search-entry',
            hint_text: `Search ${this._appsCache.length} installed apps…`,
            can_focus: true,
            x_expand: true,
        });
        topRow.add_child(search);

        const done = new St.Button({style_class: 'daf-pill-btn daf-primary', label: 'Done', can_focus: false});
        this._bindBtn(done, () => {
            this._expandedMode = 'grid';
            this._refreshExpanded();
        });
        topRow.add_child(done);
        box.add_child(topRow);

        const scroll = new St.ScrollView({
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
        });
        const listBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style: 'spacing: 3px;'});
        scroll.set_child(listBox);
        box.add_child(scroll);

        const render = () => {
            listBox.destroy_all_children();
            const q = search.get_text().trim().toLowerCase();
            const current = new Set(this._store.get(folder.id)?.items.map(it => `${it.kind}:${it.ref}`) ?? []);
            const filtered = this._appsCache.filter(a =>
                !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q)
            );
            for (const app of filtered) {
                const key = `app:${app.ref}`;
                const isIn = current.has(key);
                const row = new St.BoxLayout({
                    orientation: Clutter.Orientation.HORIZONTAL,
                    style_class: 'daf-picker-row',
                    y_align: Clutter.ActorAlign.CENTER,
                });
                row.add_child(app.gicon
                    ? new St.Icon({gicon: app.gicon, icon_size: 34})
                    : new St.Icon({icon_name: 'application-x-executable-symbolic', icon_size: 30}));
                const name = new St.Label({
                    style_class: 'daf-picker-name',
                    text: app.name,
                    x_expand: true,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                row.add_child(name);
                const toggle = new St.Button({
                    style_class: isIn ? 'daf-pill-btn daf-primary' : 'daf-pill-btn',
                    label: isIn ? 'Added' : 'Add',
                    can_focus: false,
                });
                this._bindBtn(toggle, () => {
                    if (isIn)
                        this._store.removeItem(folder.id, 'app', app.ref);
                    else
                        this._store.addItem(folder.id, {kind: 'app', ref: app.ref});
                    this._cb.onStoreChanged();
                    render();
                });
                row.add_child(toggle);
                listBox.add_child(row);
            }
        };

        search.clutter_text.connect('text-changed', render);
        render();
        global.stage.set_key_focus(search);
        return box;
    }

    // ------------------------------------------------------------------
    // Floating App Drawer (drag ANY installed app onto ANY folder!)
    // ------------------------------------------------------------------
    openDrawer() {
        this._endAppDrag();
        this.closeExpanded();
        this.closeContextMenu();
        this._appsCache = listInstalledApps();

        const m = Main.layoutManager.primaryMonitor ?? {x: 0, y: 0, width: global.stage.width || 1920, height: global.stage.height || 1080};
        const dw = Math.min(DRAWER_W, m.width - 36);
        const dh = DRAWER_H;

        if (this._drawer)
            this._drawer.destroy();

        this._syncScrim(true, 'rgba(4, 7, 14, 0.12)');
        this._cb.setLayerDimmed?.(false); // keep droplets bright so dragging onto them is crystal clear!
        this._ensureOutsideListener();

        const {shell} = this._makeDropletShell(dw, dh, DRAWER_PAD, 'crystal', 36, true);
        shell.set_position(
            Math.round(m.x + (m.width - dw) / 2),
            Math.round(m.y + m.height - dh - 24)
        );

        const content = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'daf-drawer-content',
            x: DRAWER_PAD,
            y: DRAWER_PAD,
            width: dw - DRAWER_PAD * 2,
            height: dh - DRAWER_PAD * 2,
        });
        shell.add_child(content);

        const top = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style: 'spacing: 10px;',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const titleBox = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        const titleLine = new St.BoxLayout({orientation: Clutter.Orientation.HORIZONTAL, style: 'spacing: 8px;', y_align: Clutter.ActorAlign.CENTER});
        titleLine.add_child(new St.Label({style_class: 'daf-drawer-title', text: 'App Drawer'}));
        titleLine.add_child(new St.Label({style_class: 'daf-title-count-pill', text: `${this._appsCache.length} apps`}));
        titleBox.add_child(titleLine);
        titleBox.add_child(new St.Label({
            style_class: 'daf-drawer-sub',
            text: 'Drag any app onto a folder droplet — or onto empty desktop to make a new folder',
        }));
        top.add_child(titleBox);

        const search = new St.Entry({
            style_class: 'daf-search-entry',
            hint_text: 'Filter apps…',
            can_focus: true,
            width: 224,
        });
        top.add_child(search);

        const closeBtn = new St.Button({
            style_class: 'daf-glass-icon-btn',
            can_focus: false,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 15}),
        });
        this._bindBtn(closeBtn, () => this.closeDrawer());
        top.add_child(closeBtn);
        content.add_child(top);

        const scroll = new St.ScrollView({
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
        });
        const gridBox = new St.Widget({
            x_expand: true,
            layout_manager: new Clutter.GridLayout({
                column_spacing: 6,
                row_spacing: 8,
                column_homogeneous: true,
            }),
        });
        const grid = gridBox.get_layout_manager();
        const wrap = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        wrap.add_child(gridBox);
        scroll.set_child(wrap);
        content.add_child(scroll);

        const cols = Math.max(5, Math.floor((dw - 64) / 92));
        const render = () => {
            gridBox.destroy_all_children();
            const q = search.get_text().trim().toLowerCase();
            const list = this._appsCache.filter(a => !q || a.name.toLowerCase().includes(q));
            list.forEach((app, idx) => {
                const tile = new St.Button({
                    style_class: 'daf-drawer-item',
                    reactive: true,
                    can_focus: false,
                });
                const inner = new St.BoxLayout({
                    orientation: Clutter.Orientation.VERTICAL,
                    x_align: Clutter.ActorAlign.CENTER,
                });
                inner.add_child(app.gicon
                    ? new St.Icon({gicon: app.gicon, icon_size: 46})
                    : new St.Icon({icon_name: 'application-x-executable-symbolic', icon_size: 40}));
                const lbl = new St.Label({
                    style_class: 'daf-app-label',
                    text: app.name,
                    x_align: Clutter.ActorAlign.CENTER,
                });
                lbl.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
                lbl.set_width(78);
                inner.add_child(lbl);
                tile.set_child(inner);

                tile.connect('button-press-event', (_a, event) => {
                    if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                        return Clutter.EVENT_PROPAGATE;
                    const [sx, sy] = event.get_coords();
                    this._beginAppDrag({
                        source: 'drawer',
                        item: app,
                        startX: sx,
                        startY: sy,
                        onClick: () => {
                            if (launchItem(app))
                                this.closeDrawer();
                        },
                    });
                    return Clutter.EVENT_STOP;
                });

                grid.attach(tile, idx % cols, Math.floor(idx / cols), 1, 1);
            });
        };

        search.clutter_text.connect('text-changed', render);
        render();

        this._drawer = shell;
        Main.layoutManager.uiGroup.add_child(shell);
        if (this._scrim && this._scrim.get_parent() === Main.layoutManager.uiGroup)
            Main.layoutManager.uiGroup.set_child_above_sibling(shell, this._scrim);

        shell.set_opacity(0);
        shell.set_translation(0, 44, 0);
        shell.set_scale(0.96, 0.92);
        shell.ease({
            opacity: 255,
            translation_y: 0,
            scale_x: 1.0,
            scale_y: 1.0,
            duration: 260,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
    }

    closeDrawer() {
        this._endAppDrag();
        if (this._drawer) {
            const d = this._drawer;
            this._drawer = null;
            d.ease({
                opacity: 0,
                translation_y: 38,
                scale_x: 0.96,
                scale_y: 0.94,
                duration: 180,
                mode: Clutter.AnimationMode.EASE_IN_CUBIC,
                onComplete: () => {
                    if (!d.is_destroyed?.())
                        d.destroy();
                },
            });
        }
        this._disconnectOutsideIfIdle();
    }

    // ------------------------------------------------------------------
    // Unified Non-Blocking Drag Controller
    // ------------------------------------------------------------------
    _beginAppDrag(cfg) {
        this._endAppDrag();
        this._dragState = {...cfg, active: false};

        this._dragStageId = global.stage.connect('captured-event', (_s, event) => {
            const st = this._dragState;
            if (!st) {
                this._endAppDrag();
                return Clutter.EVENT_PROPAGATE;
            }
            const type = event.type();
            if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
                this._endAppDrag();
                return Clutter.EVENT_PROPAGATE;
            }
            if (type === Clutter.EventType.MOTION) {
                if (!(event.get_state() & Clutter.ModifierType.BUTTON1_MASK)) {
                    this._endAppDrag();
                    return Clutter.EVENT_PROPAGATE;
                }
                const [sx, sy] = event.get_coords();
                if (!st.active) {
                    if (Math.hypot(sx - st.startX, sy - st.startY) < 7)
                        return Clutter.EVENT_PROPAGATE;
                    st.active = true;
                    this._cb.setLayerDimmed?.(false); // light up desktop drop targets!
                    this._dragGhost = new St.Bin({
                        style_class: 'daf-drag-ghost',
                        reactive: false,
                        child: st.item.gicon
                            ? new St.Icon({gicon: st.item.gicon, icon_size: 48})
                            : new St.Icon({icon_name: 'application-x-executable-symbolic', icon_size: 42}),
                    });
                    Main.layoutManager.uiGroup.add_child(this._dragGhost);
                    if (this._expanded)
                        this._expanded.ease({opacity: 90, duration: 120});
                    if (this._drawer)
                        this._drawer.ease({opacity: 135, duration: 120});
                }
                this._dragGhost.set_position(sx - 32, sy - 32);

                const overExpanded = this._expanded && this._pointInActor(this._expanded, sx, sy);
                const hitTile = (st.source === 'folder' && overExpanded) ? this._findTileAt(sx, sy, st.item) : null;
                if (this._hoveredTile && this._hoveredTile !== hitTile)
                    this._hoveredTile._tileBtn?.remove_style_class_name('daf-drop-over');
                this._hoveredTile = hitTile;
                if (hitTile)
                    hitTile._tileBtn?.add_style_class_name('daf-drop-over');

                const overDrawer = this._drawer && this._pointInActor(this._drawer, sx, sy);
                const hit = (!overExpanded && !overDrawer) ? this._cb.findDropletAt(sx, sy) : null;
                if (this._hoveredDroplet && this._hoveredDroplet !== hit)
                    this._hoveredDroplet.setDropHover(false);
                this._hoveredDroplet = hit;
                if (hit)
                    hit.setDropHover(true);
                return Clutter.EVENT_PROPAGATE;
            }
            if (type === Clutter.EventType.BUTTON_RELEASE) {
                const btn = event.get_button();
                if (btn !== Clutter.BUTTON_PRIMARY && btn !== 0)
                    return Clutter.EVENT_PROPAGATE;
                const [sx, sy] = event.get_coords();
                const wasActive = st.active;
                const droppedOverDrawer = this._drawer && this._pointInActor(this._drawer, sx, sy);
                const droppedOverExpanded = this._expanded && this._pointInActor(this._expanded, sx, sy);
                const targetTile = (st.source === 'folder' && droppedOverExpanded) ? this._findTileAt(sx, sy, st.item) : null;
                const targetDroplet = (!droppedOverDrawer && !droppedOverExpanded) ? this._cb.findDropletAt(sx, sy) : null;
                this._endAppDrag();

                this._defer(() => {
                    if (!wasActive) {
                        st.onClick?.();
                        return;
                    }
                    if (targetTile && targetTile._itemRef) {
                        const dst = targetTile._itemRef;
                        this._store.reorderItem(st.srcFolderId, st.item.kind, st.item.ref, dst.kind, dst.ref);
                        this._cb.onStoreChanged();
                        this._refreshExpanded();
                        return;
                    }
                    if (targetDroplet) {
                        if (st.source === 'drawer') {
                            this._store.addItem(targetDroplet.folder.id, {kind: st.item.kind, ref: st.item.ref});
                        } else if (st.source === 'folder' && st.srcFolderId !== targetDroplet.folder.id) {
                            this._store.moveItemToFolder(st.srcFolderId, targetDroplet.folder.id, st.item.kind, st.item.ref);
                        }
                        this._cb.onStoreChanged();
                        targetDroplet.pulseBounce();
                        if (this._expanded)
                            this._refreshExpanded();
                        return;
                    }
                    if (!droppedOverDrawer && !droppedOverExpanded) {
                        if (st.source === 'folder')
                            this._store.removeItem(st.srcFolderId, st.item.kind, st.item.ref);
                        const area = Main.layoutManager.primaryMonitor ?? {x: 0, y: 32, width: global.stage.width || 1920, height: (global.stage.height || 1080) - 32};
                        const [fx, fy] = findFreeSpot(sx - 96, sy - 96, DEFAULT_TILE_SIZE, this._store.folders, area);
                        const newFolder = this._store.createFolder(
                            st.item.name.split(' ')[0] || 'New Folder',
                            fx,
                            fy,
                            'crystal',
                            [{kind: st.item.kind, ref: st.item.ref}],
                            '3x2'
                        );
                        this._cb.onStoreChanged();
                        if (this._expanded)
                            this._refreshExpanded();
                        const widget = this._cb.getDropletById(newFolder.id);
                        widget?.pulseBounce();
                    }
                });
                return Clutter.EVENT_PROPAGATE;
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _findTileAt(sx, sy, excludeItem) {
        for (const tile of this._expandedTiles) {
            if (!tile || tile.is_destroyed?.() || !tile._itemRef)
                continue;
            if (tile._itemRef.kind === excludeItem.kind && tile._itemRef.ref === excludeItem.ref)
                continue;
            if (this._pointInActor(tile, sx, sy))
                return tile;
        }
        return null;
    }

    _endAppDrag() {
        if (this._dragStageId) {
            try {
                global.stage.disconnect(this._dragStageId);
            } catch {
                // ignore
            }
            this._dragStageId = 0;
        }
        if (this._hoveredTile) {
            this._hoveredTile._tileBtn?.remove_style_class_name('daf-drop-over');
            this._hoveredTile = null;
        }
        if (this._hoveredDroplet) {
            this._hoveredDroplet.setDropHover(false);
            this._hoveredDroplet = null;
        }
        if (this._dragGhost) {
            this._dragGhost.destroy();
            this._dragGhost = null;
        }
        if (this._expanded) {
            this._expanded.ease({opacity: 255, duration: 120});
            this._cb.setLayerDimmed?.(true);
        }
        if (this._drawer)
            this._drawer.ease({opacity: 255, duration: 120});
        this._dragState = null;
    }

    // ------------------------------------------------------------------
    // Right-Click Context Menus
    // ------------------------------------------------------------------
    showFolderContextMenu(folderWidget, sx, sy) {
        const folder = folderWidget.folder;
        const items = [
            {label: `Open ${folder.name}`, action: () => this.openFolder(folder.id, folderWidget)},
            {label: 'Add Apps (Search)…', action: () => this.openFolderPicker(folder.id, folderWidget)},
            {label: 'Open App Drawer (Drag Apps)', action: () => this.openDrawer()},
            {label: 'New Folder Here', action: () => {
                const area = Main.layoutManager.primaryMonitor ?? {x: 0, y: 32, width: global.stage.width || 1920, height: (global.stage.height || 1080) - 32};
                const [fx, fy] = findFreeSpot(sx + 24, sy + 24, DEFAULT_TILE_SIZE, this._store.folders, area);
                this._store.createFolder('New Folder', fx, fy, 'crystal', [], '3x2');
                this._cb.onStoreChanged();
            }},
            {label: 'Delete Folder', danger: true, action: () => { this._store.deleteFolder(folder.id); this._cb.onStoreChanged(); }},
        ];
        this._openContextMenu(items, sx, sy);
    }

    _showItemContextMenu(folder, item, sx, sy) {
        const others = this._store.folders.filter(f => f.id !== folder.id);
        const items = [
            {label: `Open ${item.name}`, action: () => { if (launchItem(item)) this.closeExpanded(); }},
            ...others.map(o => ({
                label: `Move to ${o.name}`,
                action: () => {
                    this._store.moveItemToFolder(folder.id, o.id, item.kind, item.ref);
                    this._cb.onStoreChanged();
                    this._refreshExpanded();
                },
            })),
            {
                label: 'Remove from Folder',
                danger: true,
                action: () => {
                    this._store.removeItem(folder.id, item.kind, item.ref);
                    this._cb.onStoreChanged();
                    this._refreshExpanded();
                },
            },
        ];
        this._openContextMenu(items, sx, sy);
    }

    _openContextMenu(entries, sx, sy) {
        this.closeContextMenu();
        this._ensureOutsideListener();

        const menu = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'daf-context-menu',
            reactive: true,
        });
        for (const entry of entries) {
            const b = new St.Button({
                style_class: entry.danger ? 'daf-context-item daf-danger' : 'daf-context-item',
                label: entry.label,
                can_focus: false,
                x_expand: true,
            });
            this._bindBtn(b, () => {
                this.closeContextMenu();
                entry.action();
            });
            menu.add_child(b);
        }

        const m = Main.layoutManager.primaryMonitor ?? {x: 0, y: 0, width: global.stage.width || 1920, height: global.stage.height || 1080};
        Main.layoutManager.uiGroup.add_child(menu);
        const [, natW] = menu.get_preferred_width(-1);
        const [, natH] = menu.get_preferred_height(natW);
        menu.set_position(
            Math.max(m.x + 8, Math.min(m.x + m.width - natW - 8, sx)),
            Math.max(m.y + 32, Math.min(m.y + m.height - natH - 8, sy))
        );
        this._contextMenu = menu;
    }

    closeContextMenu() {
        if (this._contextMenu) {
            this._contextMenu.destroy();
            this._contextMenu = null;
        }
        this._disconnectOutsideIfIdle();
    }

    closeAll() {
        this._endAppDrag();
        this.closeContextMenu();
        this.closeDrawer();
        this.closeExpanded();
    }

    destroy() {
        for (const id of this._idleIds) {
            try {
                GLib.source_remove(id);
            } catch {
                // ignore
            }
        }
        this._idleIds = [];
        this.closeAll();
        if (this._outsideStageId) {
            try {
                global.stage.disconnect(this._outsideStageId);
            } catch {
                // ignore
            }
            this._outsideStageId = 0;
        }
    }
}
