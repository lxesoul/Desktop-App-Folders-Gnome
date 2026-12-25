# Desktop App Folders

<p align="center">
  <img src="docs/preview-desktop.png" alt="Desktop App Folders overview" width="100%">
</p>

Free-floating **thick-glass water-droplet app folders** for **GNOME Shell 50** (Wayland & X11). Organize your desktop applications into mobile-style translucent droplets you can place anywhere on your wallpaper, open with a single click, drag apps straight into, and customize with smooth floating animations.

<p align="center">
  <img src="docs/preview-expanded.png" alt="Expanded folder in Edit mode showing Motion and Idle options" width="100%">
</p>

---

## Download

Grab the latest release zip directly from the [Releases page](https://github.com/lxesoul/Desktop-App-Folders-Gnome/releases/latest):

**`desktop-app-folders@lxesoul.shell-extension.zip`**

---

## Features

- **Move anywhere freely** — Drag any folder droplet to any position on your desktop with no grid snapping. Live anti-overlap spacing keeps neighboring droplets separated smoothly instead of stacking on top of each other.
- **Single-click open & direct switching** — Open any folder with a single click. Click a different desktop droplet while one is open to close the current folder and switch directly.
- **Click anywhere outside to close** — Tap or click on empty wallpaper, the dock, the top bar, or another app window (or press `Esc`) to smoothly dismiss open folders, menus, or the App Drawer.
- **6–9 apps visible inside each droplet** — Defaults to a clean `3×2` preview (6 icons). Toggle between `4`, `6`, and `9` icon grids and `M` / `L` / `XL` droplet sizes from the **`•••`** Style tray.
- **Drag & add any app** — Open the floating **App Drawer** from the top-bar **`Folders`** menu or inside any folder to drag any installed application directly onto any folder droplet — or drop it onto empty wallpaper to create a brand-new folder. Inside an open folder, drag apps onto each other to reorder, or drag them out to another folder.
- **Thick-glass water-droplet rendering** — Pure Cairo optical dome graphics (curved meniscus rim, specular glints, caustic glow, smoked-crystal scrim for expanded popups) with 8 tint presets: `Crystal`, `Glacier`, `Ocean`, `Iris`, `Mint`, `Amber`, `Rose`, and `Smoked`. Zero rectangular blur artifacts.
- **Smooth animations (`Float Up` & `Float` by default)** — Open any folder and tap **`✎` (Edit)** to customize per-folder motion with instant live preview:
  - **Motion (open / close / hover)**: `Ripple`, `Pop`, **`Float Up`** *(default)*, `Bloom`, `Tilt`, `Bounce`
  - **Idle (ambient desktop droplet motion)**: `Still`, **`Float`** *(default)*, `Breathe`, `Jiggle`
- **Top-bar `Folders` menu & Settings window** — Create a new folder (name + tint swatch) and jump straight into adding apps, open the App Drawer, open/add/delete existing folders, lock positions, toggle visibility, reset positions, or open the native **Extension Settings (`prefs.js`)** window (also accessible from the gear button in Extension Manager) to apply defaults across all folders live.
- **Theme-reload safe stylesheet & non-blocking events** — Automatically keeps `stylesheet.css` loaded across user-theme reloads and uses non-swallowing stage listeners so the cursor and other apps stay responsive.

---

## Installation

1. Download `desktop-app-folders@lxesoul.shell-extension.zip` from [Releases](https://github.com/lxesoul/Desktop-App-Folders-Gnome/releases/latest).
2. Install the extension:
   ```bash
   gnome-extensions install --force desktop-app-folders@lxesoul.shell-extension.zip
   ```
3. **Log out and log back in** (required on Wayland for GNOME Shell to detect a newly installed extension).
4. Enable it:
   ```bash
   gnome-extensions enable desktop-app-folders@lxesoul
   ```

### First launch
On first enable, the extension automatically creates starter folders (`Utilities`, `Internet`, `Media`, `System`) populated dynamically from applications installed on your system, with `Float Up` and `Float` animations enabled by default.

---

## Controls & Shortcuts

| Action | How |
| --- | --- |
| Open / toggle folder | Single-click a folder droplet |
| Switch directly to another folder | Click another folder droplet or bottom switcher pill |
| Move folder freely | Drag any droplet (> 6 px) |
| Close folder / App Drawer | Click outside anywhere or press `Esc` |
| Launch app & keep folder open | Hold `Shift` or `Ctrl` while clicking an app |
| Rename folder | Click the folder title inside the open popup |
| Reorder / move / create folder by drag | Drag an app tile inside the folder or from the App Drawer |
| Remove apps & change animations | Tap **`✎` (Edit)** inside an open folder |
| Change tint, preview count, size, or delete | Tap **`•••` (Style)** inside an open folder |
| Right-click options | Right-click any desktop droplet or app tile |

---

## Compatibility & Data

- **UUID**: `desktop-app-folders@lxesoul`
- **GNOME Shell**: `50`
- **Local config**: Stored per-user in `~/.local/share/desktop-app-folders/folders.json`

---

## Building from Source

```bash
git clone https://github.com/lxesoul/Desktop-App-Folders-Gnome.git
cd Desktop-App-Folders-Gnome
gnome-extensions pack --force --extra-source=src --extra-source=README.md --extra-source=LICENSE .
gnome-extensions install --force desktop-app-folders@lxesoul.shell-extension.zip
```

## Uninstall

```bash
gnome-extensions uninstall desktop-app-folders@lxesoul
```

---

## License

Licensed under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`). See [LICENSE](LICENSE) for details.
