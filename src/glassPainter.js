import Cairo from 'gi://cairo';

/**
 * Water-droplet thick-glass optical presets.
 * Keep body alpha ultra-low so the live wallpaper shines right through the droplet.
 */
export const DROPLET_PRESETS = {
    crystal: {
        label: 'Crystal',
        swatch: 'rgba(235, 245, 255, 0.88)',
        tintTop: [0.95, 0.98, 1.0, 0.14],
        tintMid: [0.85, 0.93, 1.0, 0.04],
        tintBot: [0.76, 0.88, 1.0, 0.13],
        caustic: [0.72, 0.90, 1.0, 0.34],
        rimTop: [1.0, 1.0, 1.0, 0.82],
        rimBot: [0.78, 0.93, 1.0, 0.62],
        edgeDark: [0.06, 0.10, 0.18, 0.20],
        chromaWarm: [1.0, 0.90, 0.80, 0.28],
        chromaCool: [0.46, 0.86, 1.0, 0.36],
        blurRadius: 12,
    },
    glacier: {
        label: 'Glacier',
        swatch: 'rgba(148, 210, 255, 0.92)',
        tintTop: [0.68, 0.88, 1.0, 0.18],
        tintMid: [0.42, 0.72, 0.96, 0.06],
        tintBot: [0.22, 0.56, 0.90, 0.18],
        caustic: [0.56, 0.88, 1.0, 0.42],
        rimTop: [0.94, 0.98, 1.0, 0.84],
        rimBot: [0.52, 0.84, 1.0, 0.68],
        edgeDark: [0.04, 0.14, 0.28, 0.22],
        chromaWarm: [0.86, 0.96, 1.0, 0.26],
        chromaCool: [0.28, 0.78, 1.0, 0.42],
        blurRadius: 12,
    },
    ocean: {
        label: 'Ocean',
        swatch: 'rgba(66, 148, 232, 0.92)',
        tintTop: [0.28, 0.62, 0.96, 0.20],
        tintMid: [0.14, 0.40, 0.76, 0.08],
        tintBot: [0.08, 0.28, 0.62, 0.22],
        caustic: [0.38, 0.78, 1.0, 0.38],
        rimTop: [0.84, 0.94, 1.0, 0.78],
        rimBot: [0.38, 0.74, 1.0, 0.60],
        edgeDark: [0.03, 0.09, 0.22, 0.26],
        chromaWarm: [0.76, 0.90, 1.0, 0.22],
        chromaCool: [0.22, 0.72, 1.0, 0.40],
        blurRadius: 13,
    },
    violet: {
        label: 'Iris',
        swatch: 'rgba(170, 134, 248, 0.92)',
        tintTop: [0.70, 0.56, 1.0, 0.19],
        tintMid: [0.46, 0.30, 0.82, 0.07],
        tintBot: [0.34, 0.20, 0.68, 0.20],
        caustic: [0.80, 0.66, 1.0, 0.40],
        rimTop: [0.96, 0.92, 1.0, 0.80],
        rimBot: [0.72, 0.58, 1.0, 0.64],
        edgeDark: [0.10, 0.05, 0.22, 0.24],
        chromaWarm: [1.0, 0.78, 0.96, 0.26],
        chromaCool: [0.56, 0.78, 1.0, 0.34],
        blurRadius: 13,
    },
    emerald: {
        label: 'Mint',
        swatch: 'rgba(92, 224, 180, 0.92)',
        tintTop: [0.42, 0.92, 0.76, 0.18],
        tintMid: [0.20, 0.64, 0.52, 0.06],
        tintBot: [0.10, 0.44, 0.38, 0.18],
        caustic: [0.46, 0.98, 0.82, 0.38],
        rimTop: [0.90, 1.0, 0.96, 0.80],
        rimBot: [0.42, 0.92, 0.78, 0.64],
        edgeDark: [0.03, 0.16, 0.14, 0.22],
        chromaWarm: [0.84, 1.0, 0.86, 0.24],
        chromaCool: [0.32, 0.92, 0.96, 0.36],
        blurRadius: 12,
    },
    amber: {
        label: 'Amber',
        swatch: 'rgba(252, 192, 92, 0.92)',
        tintTop: [1.0, 0.80, 0.46, 0.19],
        tintMid: [0.84, 0.52, 0.20, 0.07],
        tintBot: [0.64, 0.34, 0.10, 0.19],
        caustic: [1.0, 0.84, 0.48, 0.40],
        rimTop: [1.0, 0.96, 0.86, 0.82],
        rimBot: [1.0, 0.76, 0.38, 0.62],
        edgeDark: [0.20, 0.10, 0.02, 0.24],
        chromaWarm: [1.0, 0.88, 0.62, 0.30],
        chromaCool: [1.0, 0.66, 0.42, 0.26],
        blurRadius: 12,
    },
    rose: {
        label: 'Rose',
        swatch: 'rgba(250, 134, 174, 0.92)',
        tintTop: [1.0, 0.58, 0.74, 0.19],
        tintMid: [0.78, 0.32, 0.50, 0.07],
        tintBot: [0.58, 0.18, 0.36, 0.19],
        caustic: [1.0, 0.66, 0.80, 0.38],
        rimTop: [1.0, 0.92, 0.96, 0.80],
        rimBot: [1.0, 0.56, 0.76, 0.62],
        edgeDark: [0.20, 0.04, 0.12, 0.24],
        chromaWarm: [1.0, 0.80, 0.84, 0.28],
        chromaCool: [0.76, 0.62, 1.0, 0.34],
        blurRadius: 12,
    },
    obsidian: {
        label: 'Smoked',
        swatch: 'rgba(54, 62, 78, 0.92)',
        tintTop: [0.24, 0.28, 0.38, 0.28],
        tintMid: [0.10, 0.12, 0.18, 0.20],
        tintBot: [0.06, 0.08, 0.14, 0.34],
        caustic: [0.68, 0.82, 1.0, 0.24],
        rimTop: [1.0, 1.0, 1.0, 0.62],
        rimBot: [0.68, 0.82, 1.0, 0.42],
        edgeDark: [0.02, 0.03, 0.06, 0.40],
        chromaWarm: [1.0, 0.94, 0.88, 0.18],
        chromaCool: [0.50, 0.78, 1.0, 0.24],
        blurRadius: 14,
    },
};

export function getPreset(name) {
    return DROPLET_PRESETS[name] ?? DROPLET_PRESETS.crystal;
}

/**
 * Trace a smooth continuous-curvature iOS/liquid squircle path in Cairo.
 */
export function squirclePath(cr, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    const k = rad * 0.42;
    cr.newPath();
    cr.moveTo(x + rad, y);
    cr.lineTo(x + w - rad, y);
    cr.curveTo(x + w - k, y, x + w, y + k, x + w, y + rad);
    cr.lineTo(x + w, y + h - rad);
    cr.curveTo(x + w, y + h - k, x + w - k, y + h, x + w - rad, y + h);
    cr.lineTo(x + rad, y + h);
    cr.curveTo(x + k, y + h, x, y + h - k, x, y + h - rad);
    cr.lineTo(x, y + rad);
    cr.curveTo(x, y + k, x + k, y, x + rad, y);
    cr.closePath();
}

/**
 * Paint a realistic thick-glass water-droplet surface onto a Cairo context.
 * Designed so the live blurred wallpaper shows right through the crystal center.
 */
export function paintWaterDroplet(cr, width, height, presetName, options = {}) {
    const preset = getPreset(presetName);
    const pad = options.pad ?? 8;
    const radius = options.radius ?? Math.min(width - pad * 2, height - pad * 2) * 0.28;
    const activeDrop = Boolean(options.dropHover);
    const isExpanded = Boolean(options.expanded);

    const bx = pad;
    const by = pad;
    const bw = Math.max(10, width - pad * 2);
    const bh = Math.max(10, height - pad * 2);

    cr.setOperator(Cairo.Operator.OVER);

    // 1. Soft multi-pass ambient contact shadow underneath the thick droplet
    const shadowPasses = isExpanded ? 8 : 6;
    for (let i = shadowPasses; i >= 1; i--) {
        const s = i * (isExpanded ? 2.4 : 1.5);
        const a = (isExpanded ? 0.048 : 0.042) * ((shadowPasses + 1 - i) / shadowPasses);
        squirclePath(cr, bx - s * 0.35, by + (isExpanded ? 6 : 3.5) + s * 0.35, bw + s * 0.7, bh + s * 0.55, radius + s * 0.35);
        cr.setSourceRGBA(0.0, 0.03, 0.09, a);
        cr.fill();
    }

    // 2. Subtle caustic light pool focused below the lower-right side of the water droplet
    cr.save();
    const cx = bx + bw * 0.54;
    const cy = by + bh * 0.96;
    cr.translate(cx, cy);
    cr.scale(1.35, 0.36);
    const cGrad = new Cairo.RadialGradient(0, 0, 2, 0, 0, bw * 0.34);
    cGrad.addColorStopRGBA(0.0, preset.caustic[0], preset.caustic[1], preset.caustic[2], preset.caustic[3] * (activeDrop ? 0.95 : 0.42));
    cGrad.addColorStopRGBA(1.0, preset.caustic[0], preset.caustic[1], preset.caustic[2], 0.0);
    cr.setSource(cGrad);
    cr.arc(0, 0, bw * 0.34, 0, Math.PI * 2);
    cr.fill();
    cr.restore();

    // 3. Clip inside the droplet dome for internal glass optics
    cr.save();
    squirclePath(cr, bx, by, bw, bh, radius);
    cr.clip();

    // Ultra-transparent base lens tint (crisp thick glass with zero muddy square blur)
    const base = new Cairo.LinearGradient(bx, by, bx + bw * 0.25, by + bh);
    const boost = activeDrop ? 1.50 : isExpanded ? 1.35 : 1.15;
    base.addColorStopRGBA(0.0, preset.tintTop[0], preset.tintTop[1], preset.tintTop[2], Math.min(0.42, preset.tintTop[3] * boost));
    base.addColorStopRGBA(0.48, preset.tintMid[0], preset.tintMid[1], preset.tintMid[2], Math.min(0.32, preset.tintMid[3] * boost));
    base.addColorStopRGBA(1.0, preset.tintBot[0], preset.tintBot[1], preset.tintBot[2], Math.min(0.46, preset.tintBot[3] * boost));
    cr.setSource(base);
    cr.paint();

    // Rich smoked-crystal scrim on expanded popup & App Drawer for effortless contrast
    // while letting wallpaper light glow warmly through the thick glass dome
    if (isExpanded) {
        const scrim = new Cairo.LinearGradient(bx, by, bx + bw * 0.12, by + bh);
        scrim.addColorStopRGBA(0.0, 0.06, 0.08, 0.14, 0.56);
        scrim.addColorStopRGBA(0.45, 0.04, 0.06, 0.11, 0.62);
        scrim.addColorStopRGBA(1.0, 0.05, 0.07, 0.13, 0.68);
        cr.setSource(scrim);
        cr.paint();

        // Subtle inner upper specular frost band
        const topGlow = new Cairo.RadialGradient(
            bx + bw * 0.22,
            by + bh * 0.02,
            bw * 0.02,
            bx + bw * 0.30,
            by + bh * 0.10,
            bw * 0.68
        );
        topGlow.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, 0.18);
        topGlow.addColorStopRGBA(0.5, preset.caustic[0], preset.caustic[1], preset.caustic[2], 0.06);
        topGlow.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
        cr.setSource(topGlow);
        cr.paint();
    }

    // Internal curved glass wall thickness (dark refractive meniscus ring around perimeter)
    const wallWidth = Math.max(8, Math.min(bw, bh) * (isExpanded ? 0.042 : 0.095));
    squirclePath(cr, bx + 1, by + 1, bw - 2, bh - 2, radius - 1);
    cr.setLineWidth(wallWidth);
    const wallGrad = new Cairo.LinearGradient(bx, by, bx + bw, by + bh);
    wallGrad.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, 0.24);
    wallGrad.addColorStopRGBA(0.32, preset.edgeDark[0], preset.edgeDark[1], preset.edgeDark[2], preset.edgeDark[3] * 0.6);
    wallGrad.addColorStopRGBA(0.72, preset.edgeDark[0], preset.edgeDark[1], preset.edgeDark[2], preset.edgeDark[3] * 0.9);
    wallGrad.addColorStopRGBA(1.0, preset.caustic[0], preset.caustic[1], preset.caustic[2], 0.30);
    cr.setSource(wallGrad);
    cr.stroke();

    // Lower-right internal caustic bounce glow (light exiting thick droplet base)
    const innerCaustic = new Cairo.RadialGradient(
        bx + bw * 0.72,
        by + bh * 0.86,
        bw * 0.02,
        bx + bw * 0.66,
        by + bh * 0.82,
        Math.max(bw, bh) * 0.56
    );
    innerCaustic.addColorStopRGBA(0.0, preset.caustic[0], preset.caustic[1], preset.caustic[2], Math.min(0.55, preset.caustic[3] * (activeDrop ? 1.4 : 0.82)));
    innerCaustic.addColorStopRGBA(0.55, 1.0, 1.0, 1.0, 0.08);
    innerCaustic.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
    cr.setSource(innerCaustic);
    cr.paint();

    // Top dome glossy specular reflection sweep (real curved water surface sheen)
    const domeSheen = new Cairo.RadialGradient(
        bx + bw * 0.26,
        by + bh * 0.14,
        bw * 0.01,
        bx + bw * 0.34,
        by + bh * 0.22,
        Math.max(bw, bh) * 0.58
    );
    domeSheen.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, isExpanded ? 0.34 : 0.44);
    domeSheen.addColorStopRGBA(0.32, 1.0, 1.0, 1.0, isExpanded ? 0.10 : 0.16);
    domeSheen.addColorStopRGBA(0.68, 1.0, 1.0, 1.0, 0.02);
    domeSheen.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
    cr.setSource(domeSheen);
    cr.paint();

    // Crisp curved meniscus highlight arc at upper-left (iconic water droplet glint!)
    if (!isExpanded) {
        cr.save();
        cr.translate(bx + bw * 0.22, by + bh * 0.14);
        cr.rotate(-0.42);
        cr.scale(1.9, 0.65);
        const glint = new Cairo.RadialGradient(0, 0, 0.5, 0, 0, bw * 0.085);
        glint.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, 0.80);
        glint.addColorStopRGBA(0.5, 1.0, 1.0, 1.0, 0.28);
        glint.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
        cr.setSource(glint);
        cr.arc(0, 0, bw * 0.085, 0, Math.PI * 2);
        cr.fill();
        cr.restore();

        // Tiny secondary droplet glint ellipse along upper-left curve
        cr.save();
        cr.translate(bx + bw * 0.132, by + bh * 0.242);
        cr.rotate(-0.98);
        cr.scale(1.4, 0.72);
        const dotGlint = new Cairo.RadialGradient(0, 0, 0.2, 0, 0, Math.max(2.2, bw * 0.022));
        dotGlint.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, 0.68);
        dotGlint.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
        cr.setSource(dotGlint);
        cr.arc(0, 0, Math.max(2.2, bw * 0.022), 0, Math.PI * 2);
        cr.fill();
        cr.restore();

        // Subtle lower-right bright caustic crescent inside curved droplet base
        cr.save();
        cr.translate(bx + bw * 0.76, by + bh * 0.855);
        cr.rotate(-0.56);
        cr.scale(2.1, 0.48);
        const lowGlint = new Cairo.RadialGradient(0, 0, 0.4, 0, 0, bw * 0.075);
        lowGlint.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, 0.36);
        lowGlint.addColorStopRGBA(0.6, preset.caustic[0], preset.caustic[1], preset.caustic[2], 0.18);
        lowGlint.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
        cr.setSource(lowGlint);
        cr.arc(0, 0, bw * 0.075, 0, Math.PI * 2);
        cr.fill();
        cr.restore();
    } else {
        // Subtle elongated glass sheen across top edge of expanded sheet
        const topBar = new Cairo.LinearGradient(bx, by, bx, by + bh * 0.20);
        topBar.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, 0.22);
        topBar.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
        cr.setSource(topBar);
        cr.rectangle(bx, by, bw, bh * 0.20);
        cr.fill();
    }

    // Subtle chromatic dispersion edge glints (warm upper-right, cool lower-left)
    squirclePath(cr, bx + 2.2, by + 2.2, bw - 4.4, bh - 4.4, radius - 2.0);
    const chroma = new Cairo.LinearGradient(bx + bw, by, bx, by + bh);
    chroma.addColorStopRGBA(0.0, preset.chromaWarm[0], preset.chromaWarm[1], preset.chromaWarm[2], preset.chromaWarm[3]);
    chroma.addColorStopRGBA(0.5, 1.0, 1.0, 1.0, 0.04);
    chroma.addColorStopRGBA(1.0, preset.chromaCool[0], preset.chromaCool[1], preset.chromaCool[2], preset.chromaCool[3]);
    cr.setSource(chroma);
    cr.setLineWidth(isExpanded ? 2.2 : 2.8);
    cr.stroke();

    cr.restore();

    // 4. Outer crisp Fresnel glass perimeter stroke (thick-glass edge refraction!)
    const rimGrad = new Cairo.LinearGradient(bx, by, bx + bw * 0.85, by + bh);
    rimGrad.addColorStopRGBA(0.0, preset.rimTop[0], preset.rimTop[1], preset.rimTop[2], activeDrop ? 0.99 : isExpanded ? 0.68 : preset.rimTop[3]);
    rimGrad.addColorStopRGBA(0.35, 1.0, 1.0, 1.0, isExpanded ? 0.28 : 0.22);
    rimGrad.addColorStopRGBA(0.68, 1.0, 1.0, 1.0, isExpanded ? 0.18 : 0.14);
    rimGrad.addColorStopRGBA(1.0, preset.rimBot[0], preset.rimBot[1], preset.rimBot[2], activeDrop ? 0.96 : isExpanded ? 0.56 : preset.rimBot[3]);
    squirclePath(cr, bx + 0.75, by + 0.75, bw - 1.5, bh - 1.5, radius - 0.5);
    cr.setSource(rimGrad);
    cr.setLineWidth(activeDrop ? 2.6 : isExpanded ? 1.5 : 1.75);
    cr.stroke();

    // 5. Hairline inner bright lip for tactile thickness
    squirclePath(cr, bx + 2.6, by + 2.6, bw - 5.2, bh - 5.2, radius - 2.2);
    const innerLip = new Cairo.LinearGradient(bx, by, bx, by + bh * 0.36);
    innerLip.addColorStopRGBA(0.0, 1.0, 1.0, 1.0, 0.34);
    innerLip.addColorStopRGBA(1.0, 1.0, 1.0, 1.0, 0.0);
    cr.setSource(innerLip);
    cr.setLineWidth(1.0);
    cr.stroke();
}

/**
 * Compute safe inset for an internal Shell.BlurEffect child so its rectangular
 * blur never pokes past the outer rounded squircle corner.
 */
export function getSafeBlurInset(radius) {
    return Math.ceil(radius * 0.24);
}
