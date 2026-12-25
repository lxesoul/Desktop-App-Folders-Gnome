import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {paintWaterDroplet} from './glassPainter.js';
import {clampFolderXY, constrainDragPosition, DROPLET_PAD, resolveItem} from './store.js';

const DRAG_THRESHOLD_PX = 6;
const PAD = DROPLET_PAD;

export const FolderWidget = GObject.registerClass({
    GTypeName: 'DesktopAppFolderWidget',
}, class FolderWidget extends St.Widget {
    _init(folder, callbacks) {
        super._init({
            style_class: 'daf-folder-root',
            reactive: true,
            track_hover: true,
            can_focus: false,
            layout_manager: new Clutter.BinLayout(),
        });

        this.folder = folder;
        this._cb = callbacks;
        this._dropHover = false;
        this._pressActive = false;
        this._dragging = false;
        this._hovered = false;
        this._stageCapturedId = 0;
        this._pendingOpenIdleId = 0;
        this._idleTimerId = 0;
        this._idlePhase = (folder.id.charCodeAt(0) % 7) * 0.85;
        this._activeIdleMode = null;

        this._stack = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.START,
        });
        this.add_child(this._stack);

        // Pure Cairo thick-glass water droplet (no Shell.BlurEffect -> zero square corners or hover glitches!)
        this._dropletFrame = new St.Widget({
            reactive: true,
            can_focus: false,
        });
        this._dropletFrame.set_pivot_point(0.5, 0.5);
        this._stack.add_child(this._dropletFrame);

        this._glassCanvas = new St.DrawingArea({
            reactive: false,
        });
        this._glassCanvas.connect('repaint', area => this._repaintGlass(area));
        this._dropletFrame.add_child(this._glassCanvas);

        this._gridContainer = new St.Widget({
            reactive: false,
            layout_manager: new Clutter.GridLayout(),
        });
        this._gridWrap = new St.Bin({
            reactive: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            child: this._gridContainer,
        });
        this._dropletFrame.add_child(this._gridWrap);

        // Crisp floating label pill under droplet
        this._labelPill = new St.Label({
            style_class: 'daf-folder-label-pill',
            text: folder.name,
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._stack.add_child(this._labelPill);

        // Transient "+ Add" drop badge
        this._dropBadge = new St.Label({
            style_class: 'daf-folder-drop-badge',
            text: 'Drop to add',
            visible: false,
        });
        this._dropletFrame.add_child(this._dropBadge);

        this._bindPointer();
        this.sync(folder);
    }

    _repaintGlass(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        try {
            const inner = Math.min(w - PAD * 2, h - PAD * 2);
            paintWaterDroplet(cr, w, h, this.folder.color, {
                pad: PAD,
                radius: inner * 0.28,
                dropHover: this._dropHover,
                expanded: false,
            });
        } finally {
            cr.$dispose?.();
        }
    }

    _getWorkArea() {
        return Main.layoutManager.primaryMonitor ?? {x: 0, y: 32, width: global.stage.width || 1920, height: (global.stage.height || 1080) - 32};
    }

    sync(folder) {
        this.folder = folder;
        const size = folder.size ?? 172;
        const total = size + PAD * 2;

        this._dropletFrame.set_size(total, total);
        this._glassCanvas.set_position(0, 0);
        this._glassCanvas.set_size(total, total);
        this._gridWrap.set_position(PAD, PAD);
        this._gridWrap.set_size(size, size);
        this._dropBadge.set_position(Math.round((total - 86) / 2), 6);

        this._labelPill.set_text(folder.name);
        // Clamp using numeric dimensions (avoids get_theme_node warning before stage attach)
        const [cx, cy] = clampFolderXY(folder.x ?? 42, folder.y ?? 58, size, this._getWorkArea());
        this.set_position(cx, cy);
        this._rebuildMiniGrid(size);
        this._glassCanvas.queue_repaint();
        this._syncIdleMotion();
    }

    _stopIdleMotion() {
        if (this._idleTimerId) {
            GLib.source_remove(this._idleTimerId);
            this._idleTimerId = 0;
        }
        this._activeIdleMode = null;
        if (this._dropletFrame && !this._dropletFrame.is_destroyed?.()) {
            this._dropletFrame.remove_all_transitions();
            this._dropletFrame.set_translation(0, 0, 0);
            this._dropletFrame.set_rotation_angle(Clutter.RotateAxis.Z_AXIS, 0);
            this._dropletFrame.set_scale(1.0, 1.0);
        }
    }

    _syncIdleMotion() {
        const mode = this.folder.idle_motion ?? 'float';
        if (mode === 'none') {
            if (this._activeIdleMode !== null)
                this._stopIdleMotion();
            return;
        }
        if (this._activeIdleMode === mode && this._idleTimerId)
            return;
        this._stopIdleMotion();
        this._activeIdleMode = mode;

        const periodMs = mode === 'jiggle' ? 280 : mode === 'float' ? 1400 : 1700;
        let dir = 1;
        const step = () => {
            if (!this._dropletFrame || this._dropletFrame.is_destroyed?.()) {
                this._idleTimerId = 0;
                return GLib.SOURCE_REMOVE;
            }
            if (!this._dragging && !this._dropHover && !this._hovered) {
                if (mode === 'float') {
                    this._dropletFrame.ease({
                        translation_y: dir * -4.5,
                        duration: periodMs,
                        mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                    });
                } else if (mode === 'breathe') {
                    const sx = dir > 0 ? 1.032 : 0.992;
                    const sy = dir > 0 ? 1.024 : 1.004;
                    this._dropletFrame.ease({
                        scale_x: sx,
                        scale_y: sy,
                        duration: periodMs,
                        mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                    });
                } else if (mode === 'jiggle') {
                    this._dropletFrame.ease({
                        rotation_angle_z: dir * 2.1,
                        duration: periodMs,
                        mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                    });
                }
                dir *= -1;
            }
            this._idleTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, periodMs + 40, step);
            return GLib.SOURCE_REMOVE;
        };

        const stagger = Math.round((this._idlePhase * 180) % 450);
        this._idleTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(60, stagger), step);
    }

    _rebuildMiniGrid(size) {
        const grid = this._gridContainer.get_layout_manager();
        this._gridContainer.destroy_all_children();

        const mode = this.folder.grid_mode ?? '3x2';
        let cols = 3;
        let rows = 2;
        if (mode === '3x3') {
            cols = 3;
            rows = 3;
        } else if (mode === '2x2') {
            cols = 2;
            rows = 2;
        }

        const maxSlots = cols * rows;
        const innerPad = Math.round(size * (cols === 3 ? 0.115 : 0.135));
        const colSpacing = Math.round(size * (cols === 3 ? 0.055 : 0.08));
        const rowSpacing = Math.round(size * (rows === 3 ? 0.055 : rows === 2 && cols === 3 ? 0.105 : 0.08));
        const availW = size - innerPad * 2 - colSpacing * (cols - 1);
        const availH = size - innerPad * 2 - rowSpacing * (rows - 1);
        const iconPx = Math.max(26, Math.floor(Math.min(availW / cols, availH / rows)));

        grid.set_column_spacing(colSpacing);
        grid.set_row_spacing(rowSpacing);
        grid.set_column_homogeneous(true);
        grid.set_row_homogeneous(true);

        const items = this.folder.items.slice(0, maxSlots);
        if (items.length === 0) {
            const plus = new St.Icon({
                icon_name: 'list-add-symbolic',
                icon_size: Math.round(size * 0.28),
                style: 'color: rgba(255,255,255,0.68);',
            });
            grid.attach(plus, 0, 0, 1, 1);
            return;
        }

        items.forEach((entry, idx) => {
            const resolved = resolveItem(entry);
            const r = Math.floor(idx / cols);
            const c = idx % cols;
            const iconWidget = resolved.gicon
                ? new St.Icon({
                    gicon: resolved.gicon,
                    icon_size: iconPx,
                    style: resolved.missing ? 'opacity: 0.42;' : '',
                })
                : new St.Icon({
                    icon_name: 'application-x-executable-symbolic',
                    icon_size: iconPx,
                    style: 'color: rgba(255,255,255,0.85);',
                });
            grid.attach(iconWidget, c, r, 1, 1);
        });
    }

    getDropletStageRect() {
        const [x, y] = this._dropletFrame.get_transformed_position();
        const [w, h] = this._dropletFrame.get_transformed_size();
        return {x: x + PAD, y: y + PAD, w: w - PAD * 2, h: h - PAD * 2};
    }

    getCenterStagePos() {
        const r = this.getDropletStageRect();
        return {x: r.x + r.w / 2, y: r.y + r.h / 2};
    }

    containsStagePoint(px, py) {
        const r = this.getDropletStageRect();
        return px >= r.x - 10 && px <= r.x + r.w + 10 && py >= r.y - 10 && py <= r.y + r.h + 10;
    }

    setDropHover(active) {
        if (this._dropHover === active)
            return;
        this._dropHover = active;
        this._dropBadge.visible = active;
        this._glassCanvas.queue_repaint();
        this._dropletFrame.ease({
            scale_x: active ? 1.06 : 1.0,
            scale_y: active ? 1.06 : 1.0,
            duration: 130,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    pulseBounce() {
        this._dropletFrame.ease({
            scale_x: 1.08,
            scale_y: 1.08,
            duration: 100,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (this._dropletFrame && !this._dropletFrame.is_destroyed?.()) {
                    this._dropletFrame.ease({
                        scale_x: 1.0,
                        scale_y: 1.0,
                        duration: 200,
                        mode: Clutter.AnimationMode.EASE_OUT_BACK,
                    });
                }
            },
        });
    }

    _bindPointer() {
        this._dropletFrame.connect('enter-event', () => {
            this._hovered = true;
            if (!this._dragging && !this._dropHover) {
                const motion = this.folder.motion ?? 'float';
                if (motion === 'ripple') {
                    this._dropletFrame.ease({
                        scale_x: 1.045,
                        scale_y: 0.985,
                        duration: 110,
                        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                        onComplete: () => {
                            if (this._hovered && !this._dragging && !this._dropletFrame.is_destroyed?.()) {
                                this._dropletFrame.ease({
                                    scale_x: 1.028,
                                    scale_y: 1.028,
                                    duration: 150,
                                    mode: Clutter.AnimationMode.EASE_OUT_BACK,
                                });
                            }
                        },
                    });
                } else if (motion === 'tilt') {
                    this._dropletFrame.ease({
                        scale_x: 1.032,
                        scale_y: 1.032,
                        rotation_angle_z: -2.4,
                        duration: 150,
                        mode: Clutter.AnimationMode.EASE_OUT_BACK,
                    });
                } else if (motion === 'bounce') {
                    this._dropletFrame.ease({
                        translation_y: -6,
                        scale_x: 1.03,
                        scale_y: 1.03,
                        duration: 140,
                        mode: Clutter.AnimationMode.EASE_OUT_BACK,
                    });
                } else {
                    this._dropletFrame.ease({
                        scale_x: 1.032,
                        scale_y: 1.032,
                        duration: 130,
                        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    });
                }
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this._dropletFrame.connect('leave-event', () => {
            this._hovered = false;
            if (!this._dragging && !this._dropHover) {
                this._dropletFrame.ease({
                    scale_x: 1.0,
                    scale_y: 1.0,
                    translation_y: 0,
                    rotation_angle_z: 0,
                    duration: 160,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this._dropletFrame.connect('button-press-event', (_actor, event) => {
            const btn = event.get_button();
            if (btn === Clutter.BUTTON_SECONDARY) {
                const [sx, sy] = event.get_coords();
                this._cb.onContextMenu(this, sx, sy);
                return Clutter.EVENT_STOP;
            }
            if (btn !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;

            const [sx, sy] = event.get_coords();
            this._pressActive = true;
            this._dragging = false;
            this._startPointerX = sx;
            this._startPointerY = sy;
            this._startFolderX = this.x;
            this._startFolderY = this.y;
            this._grabStagePointer();
            return Clutter.EVENT_STOP;
        });
    }

    _grabStagePointer() {
        this._releaseStagePointer();
        // Safe non-swallowing captured-event listener: ALWAYS returns EVENT_PROPAGATE
        // so the mouse, buttons, and apps across GNOME can NEVER freeze!
        this._stageCapturedId = global.stage.connect('captured-event', (_stage, event) => {
            if (!this._pressActive) {
                this._releaseStagePointer();
                return Clutter.EVENT_PROPAGATE;
            }
            const type = event.type();
            if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
                this._cancelDrag();
                return Clutter.EVENT_PROPAGATE;
            }
            if (type === Clutter.EventType.MOTION) {
                // Self-heal if Wayland / trackpad palm rejection missed a button-release-event
                const state = event.get_state();
                if (!(state & Clutter.ModifierType.BUTTON1_MASK)) {
                    this._finishPointer();
                    return Clutter.EVENT_PROPAGATE;
                }
                const [sx, sy] = event.get_coords();
                const dx = sx - this._startPointerX;
                const dy = sy - this._startPointerY;
                if (!this._dragging) {
                    if (this._cb.isLocked() || Math.hypot(dx, dy) < DRAG_THRESHOLD_PX)
                        return Clutter.EVENT_PROPAGATE;
                    this._dragging = true;
                    this._dropletFrame.ease({
                        scale_x: 1.045,
                        scale_y: 1.045,
                        rotation_angle_z: 0,
                        translation_y: 0,
                        duration: 90,
                        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    });
                    this.get_parent()?.set_child_above_sibling(this, null);
                }
                const others = this._cb.getOtherFolders(this.folder.id);
                const [nx, ny] = constrainDragPosition(
                    this._startFolderX + dx,
                    this._startFolderY + dy,
                    this.x,
                    this.y,
                    this.folder.size ?? 172,
                    others,
                    this._getWorkArea()
                );
                this.set_position(nx, ny);
                return Clutter.EVENT_PROPAGATE;
            }
            if (type === Clutter.EventType.BUTTON_RELEASE) {
                const btn = event.get_button();
                if (btn === Clutter.BUTTON_PRIMARY || btn === 0)
                    this._finishPointer();
                return Clutter.EVENT_PROPAGATE;
            }
            return Clutter.EVENT_PROPAGATE;
        });
    }

    _cancelDrag() {
        const wasDragging = this._dragging;
        this._pressActive = false;
        this._dragging = false;
        this._releaseStagePointer();
        this._dropletFrame?.ease({
            scale_x: 1.0,
            scale_y: 1.0,
            duration: 130,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        if (wasDragging)
            this.set_position(this._startFolderX, this._startFolderY);
    }

    _finishPointer() {
        const wasDragging = this._dragging;
        this._pressActive = false;
        this._dragging = false;
        this._releaseStagePointer();
        this._dropletFrame?.ease({
            scale_x: 1.0,
            scale_y: 1.0,
            duration: 150,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        if (wasDragging) {
            this._cb.onMoved(this.folder.id, Math.round(this.x), Math.round(this.y));
        } else {
            // Defer opening until after Clutter finishes dispatching the button-release-event
            if (this._pendingOpenIdleId)
                GLib.source_remove(this._pendingOpenIdleId);
            this._pendingOpenIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._pendingOpenIdleId = 0;
                if (!this.is_destroyed?.())
                    this._cb.onOpen(this);
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _releaseStagePointer() {
        if (this._stageCapturedId) {
            try {
                global.stage.disconnect(this._stageCapturedId);
            } catch {
                // ignore
            }
            this._stageCapturedId = 0;
        }
    }

    destroy() {
        this._pressActive = false;
        this._dragging = false;
        this._stopIdleMotion();
        this._releaseStagePointer();
        if (this._pendingOpenIdleId) {
            GLib.source_remove(this._pendingOpenIdleId);
            this._pendingOpenIdleId = 0;
        }
        super.destroy();
    }
});
