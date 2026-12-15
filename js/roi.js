// 画像の表示と、解析範囲（ROI）の操作
(function (SP) {
    'use strict';

    const MAX_DISPLAY = 1600;   // 表示用に縮小するときの長辺の最大（画素）
    const HANDLE_PX = 9;        // つまみの半径（画面上の px）
    const HIT_PX = 26;          // つまみに触れたとみなす距離（画面上の px、指でも押しやすく）

    // ===== 画像の読み込み =====
    // 全画素は元の大きさのキャンバスに、表示用は縮小したキャンバスに置く
    SP.makeImageEntry = (source, name) => {
        const w = source.naturalWidth || source.width;
        const h = source.naturalHeight || source.height;
        const full = document.createElement('canvas');
        full.width = w; full.height = h;
        const ctx = full.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(source, 0, 0);
        const scale = Math.min(1, MAX_DISPLAY / Math.max(w, h));
        const base = document.createElement('canvas');
        base.width = Math.round(w * scale);
        base.height = Math.round(h * scale);
        const bctx = base.getContext('2d');
        bctx.imageSmoothingQuality = 'high';
        bctx.drawImage(source, 0, 0, base.width, base.height);
        return { name, w, h, canvas: full, ctx, base, scale };
    };

    // ===== 範囲の初期値 =====
    SP.rectPoly = (cx, cy, halfW, halfH) => [
        { x: cx - halfW, y: cy - halfH }, { x: cx + halfW, y: cy - halfH },
        { x: cx + halfW, y: cy + halfH }, { x: cx - halfW, y: cy + halfH }
    ];

    // 測定の種類と画像に合わせて、範囲を置く（保存してあればそれを使う）
    SP.ensureRois = (useSaved = true) => {
        const st = SP.state;
        const mode = st.mode;
        for (const key of SP.MODES[mode].rois) {
            const img = st.images[SP.imageKeyFor(mode, key)];
            if (!img) continue;
            if (st.rois[mode][key]) continue;
            const saved = useSaved ? SP.restoreRoi(mode, key, img) : null;
            st.rois[mode][key] = saved || SP.defaultRoi(mode, key, img);
        }
    };

    SP.defaultRoi = (mode, key, img) => {
        const horiz = SP.state.direction === 'horizontal';
        const cx = img.w / 2, cy = img.h / 2;
        const halfAlong = (horiz ? img.w : img.h) * 0.35;
        const halfAcross = (horiz ? img.h : img.w) * 0.04;
        let shift = 0;
        if (mode === 'same') shift = (key === 'ref' ? -1 : 1) * halfAcross * 2.6;
        return horiz
            ? SP.rectPoly(cx, cy + shift, halfAlong, halfAcross)
            : SP.rectPoly(cx + shift, cy, halfAcross, halfAlong);
    };

    // 波長の向きを変えたら、範囲の縦横を入れ替える（中心はそのまま）
    SP.swapRoisForDirection = () => {
        const st = SP.state;
        for (const mode of Object.keys(st.rois)) {
            for (const key of Object.keys(st.rois[mode])) {
                const q = st.rois[mode][key];
                const c = center(q);
                const lu = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) / 2;
                const lv = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) / 2;
                st.rois[mode][key] = SP.rectPoly(c.x, c.y, lv, lu);
            }
        }
    };

    // ===== 描画 =====
    const center = (q) => ({ x: q.reduce((s, p) => s + p.x, 0) / 4, y: q.reduce((s, p) => s + p.y, 0) / 4 });

    // 回転のつまみ：上の辺の中点から外側へ
    function rotHandle(q, img, cssScale) {
        const top = { x: (q[0].x + q[1].x) / 2, y: (q[0].y + q[1].y) / 2 };
        const bot = { x: (q[3].x + q[2].x) / 2, y: (q[3].y + q[2].y) / 2 };
        const dx = top.x - bot.x, dy = top.y - bot.y;
        const len = Math.hypot(dx, dy) || 1;
        const off = 34 / cssScale;   // 画面上で 34 px 外側
        return { x: top.x + (dx / len) * off, y: top.y + (dy / len) * off, from: top };
    }

    // 画面上の 1 px が画像の何 px か
    function cssScaleOf(canvas, img) {
        const r = canvas.getBoundingClientRect();
        return r.width > 0 ? r.width / img.w : img.scale;
    }

    SP.drawPreview = (imageKey) => {
        const st = SP.state;
        const canvas = SP.$(`preview-${imageKey}`);
        const img = st.images[imageKey];
        if (!img) return;
        if (canvas.width !== img.base.width || canvas.height !== img.base.height) {
            canvas.width = img.base.width;
            canvas.height = img.base.height;
        }
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img.base, 0, 0);
        const k = img.scale;   // 画像座標 → 表示キャンバス
        const cssScale = cssScaleOf(canvas, img);
        const px = (v) => (v / cssScale) * k;   // 画面上 v px を表示キャンバスの長さに

        for (const roiKey of roisOn(imageKey)) {
            const q = st.rois[st.mode][roiKey];
            if (!q) continue;
            const style = SP.ROI_STYLE[roiKey];
            ctx.save();
            // 範囲の外を少し暗くして、範囲を目立たせる
            ctx.beginPath();
            q.forEach((p, i) => (i ? ctx.lineTo(p.x * k, p.y * k) : ctx.moveTo(p.x * k, p.y * k)));
            ctx.closePath();
            ctx.lineWidth = px(2.5);
            ctx.strokeStyle = style.color;
            ctx.stroke();
            ctx.fillStyle = 'rgba(255,255,255,0.06)';
            ctx.fill();

            // 名前（参照・試料）
            ctx.fillStyle = style.color;
            ctx.font = `bold ${px(14)}px system-ui, sans-serif`;
            ctx.textBaseline = 'bottom';
            const lab = `${style.label}`;
            const tl = q.reduce((a, p) => (p.y + p.x * 0.001 < a.y + a.x * 0.001 ? p : a), q[0]);
            ctx.lineWidth = px(3);
            ctx.strokeStyle = 'rgba(0,0,0,0.7)';
            ctx.strokeText(lab, tl.x * k, tl.y * k - px(6));
            ctx.fillText(lab, tl.x * k, tl.y * k - px(6));

            // 中心線（この線に沿って波長が並ぶ）
            const horiz = st.direction === 'horizontal';
            const m = SP.squareToQuad(q);
            const a = horiz ? m(0, 0.5) : m(0.5, 0), b = horiz ? m(1, 0.5) : m(0.5, 1);
            ctx.setLineDash([px(6), px(5)]);
            ctx.lineWidth = px(1.2);
            ctx.strokeStyle = style.color;
            ctx.beginPath(); ctx.moveTo(a.x * k, a.y * k); ctx.lineTo(b.x * k, b.y * k); ctx.stroke();
            ctx.setLineDash([]);

            // つまみ
            const r = px(HANDLE_PX);
            for (const p of q) {
                ctx.beginPath(); ctx.arc(p.x * k, p.y * k, r, 0, Math.PI * 2);
                ctx.fillStyle = '#fff'; ctx.fill();
                ctx.lineWidth = px(2.5); ctx.strokeStyle = style.color; ctx.stroke();
            }
            if (st.shape === 'rect') {
                const h = rotHandle(q, img, cssScale);
                ctx.beginPath(); ctx.moveTo(h.from.x * k, h.from.y * k); ctx.lineTo(h.x * k, h.y * k);
                ctx.lineWidth = px(1.5); ctx.strokeStyle = style.color; ctx.stroke();
                ctx.beginPath(); ctx.arc(h.x * k, h.y * k, r, 0, Math.PI * 2);
                ctx.fillStyle = style.color; ctx.fill();
                ctx.lineWidth = px(2); ctx.strokeStyle = '#fff'; ctx.stroke();
                // 回転の印
                ctx.beginPath(); ctx.arc(h.x * k, h.y * k, r * 0.5, -Math.PI * 0.2, Math.PI * 1.3);
                ctx.lineWidth = px(1.5); ctx.stroke();
            }
            ctx.restore();
        }
    };

    function roisOn(imageKey) {
        const st = SP.state;
        return SP.MODES[st.mode].rois.filter(k => SP.imageKeyFor(st.mode, k) === imageKey);
    }

    SP.redrawPreviews = () => {
        SP.drawPreview('primary');
        if (SP.state.mode === 'diff') SP.drawPreview('secondary');
    };

    // ===== 操作 =====
    function inside(pt, q) {
        let c = false;
        for (let i = 0, j = 3; i < 4; j = i++) {
            const a = q[i], b = q[j];
            if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c;
        }
        return c;
    }

    SP.setupPreviewEvents = (imageKey, onChange, onEnd) => {
        const canvas = SP.$(`preview-${imageKey}`);
        let drag = null;

        const toImage = (clientX, clientY) => {
            const img = SP.state.images[imageKey];
            const r = canvas.getBoundingClientRect();
            return { x: ((clientX - r.left) / r.width) * img.w, y: ((clientY - r.top) / r.height) * img.h };
        };

        // 触れた位置にあるもの（回転つまみ → 角 → 範囲の内側）
        const hitTest = (m) => {
            const st = SP.state;
            const img = st.images[imageKey];
            if (!img) return null;
            const cssScale = cssScaleOf(canvas, img);
            const hit = HIT_PX / cssScale;
            const keys = roisOn(imageKey);
            for (const key of keys) {
                const q = st.rois[st.mode][key];
                if (!q) continue;
                if (st.shape === 'rect') {
                    const h = rotHandle(q, img, cssScale);
                    if (Math.hypot(m.x - h.x, m.y - h.y) < hit) return { key, part: 'rot' };
                }
                let best = -1, bd = hit;
                q.forEach((p, i) => { const d = Math.hypot(m.x - p.x, m.y - p.y); if (d < bd) { bd = d; best = i; } });
                if (best >= 0) return { key, part: best };
            }
            for (const key of keys) {
                const q = st.rois[st.mode][key];
                if (q && inside(m, q)) return { key, part: 'move' };
            }
            return null;
        };

        const start = (clientX, clientY) => {
            const m = toImage(clientX, clientY);
            const h = hitTest(m);
            if (!h) return false;
            drag = { ...h, last: m };
            return true;
        };

        const move = (clientX, clientY) => {
            if (!drag) return;
            const st = SP.state;
            const m = toImage(clientX, clientY);
            const q = st.rois[st.mode][drag.key];
            const dx = m.x - drag.last.x, dy = m.y - drag.last.y;
            if (drag.part === 'move') {
                for (const p of q) { p.x += dx; p.y += dy; }
            } else if (drag.part === 'rot') {
                const c = center(q);
                const a0 = Math.atan2(drag.last.y - c.y, drag.last.x - c.x);
                const a1 = Math.atan2(m.y - c.y, m.x - c.x);
                const da = a1 - a0, cs = Math.cos(da), sn = Math.sin(da);
                for (const p of q) {
                    const px = p.x - c.x, py = p.y - c.y;
                    p.x = c.x + px * cs - py * sn;
                    p.y = c.y + px * sn + py * cs;
                }
            } else if (st.shape === 'free') {
                q[drag.part].x += dx; q[drag.part].y += dy;
            } else {
                // 長方形のまま：向かいの角を固定して大きさを変える
                const i = drag.part, o = (i + 2) % 4, a1 = (i + 1) % 4, a2 = (i + 3) % 4;
                const f = q[o];
                const tx = q[i].x + dx - f.x, ty = q[i].y + dy - f.y;
                const u1 = unit(q[a1].x - f.x, q[a1].y - f.y), u2 = unit(q[a2].x - f.x, q[a2].y - f.y);
                const p1 = tx * u1.x + ty * u1.y, p2 = tx * u2.x + ty * u2.y;
                q[i] = { x: f.x + p1 * u1.x + p2 * u2.x, y: f.y + p1 * u1.y + p2 * u2.y };
                q[a1] = { x: f.x + p1 * u1.x, y: f.y + p1 * u1.y };
                q[a2] = { x: f.x + p2 * u2.x, y: f.y + p2 * u2.y };
            }
            drag.last = m;
            SP.drawPreview(imageKey);
            onChange();
        };

        const end = () => {
            if (!drag) return;
            drag = null;
            onEnd();
        };

        // マウス・ペン
        canvas.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'touch') return;
            if (start(e.clientX, e.clientY)) {
                canvas.setPointerCapture(e.pointerId);
                e.preventDefault();
            }
        });
        canvas.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'touch') return;
            if (drag) move(e.clientX, e.clientY);
            else {
                const img = SP.state.images[imageKey];
                if (!img) return;
                const h = hitTest(toImage(e.clientX, e.clientY));
                canvas.style.cursor = !h ? 'default' : h.part === 'move' ? 'move' : h.part === 'rot' ? 'grab' : 'nwse-resize';
            }
        });
        canvas.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') end(); });
        canvas.addEventListener('pointercancel', (e) => { if (e.pointerType !== 'touch') end(); });

        // 指：範囲やつまみに触れたときだけ画面のスクロールを止める
        canvas.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            const t = e.touches[0];
            if (start(t.clientX, t.clientY)) e.preventDefault();
        }, { passive: false });
        canvas.addEventListener('touchmove', (e) => {
            if (!drag) return;
            e.preventDefault();
            const t = e.touches[0];
            move(t.clientX, t.clientY);
        }, { passive: false });
        canvas.addEventListener('touchend', end);
        canvas.addEventListener('touchcancel', end);
    };

    const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };
})(window.SP);
