// 画像の範囲（4 隅）からスペクトルの強度分布を取り出す
// OpenCV を使わず、4 隅を長方形に写す変換（射影変換）を自前で計算する
(function (SP) {
    'use strict';

    const MAX_ACROSS = 240;   // 幅方向（波長と直角）に取る点の最大数。多すぎても結果はほぼ同じ
    const SAT_LEVEL = 250;    // これ以上を白飛びとみなす

    // 単位正方形 (u, v) → 四角形 [TL, TR, BR, BL] の射影変換（Heckbert の式）
    function squareToQuad(q) {
        const [p0, p1, p2, p3] = q;
        const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
        const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
        const den = dx1 * dy2 - dx2 * dy1;
        let g = 0, h = 0;
        if (Math.abs(den) > 1e-9) {
            g = (dx3 * dy2 - dx2 * dy3) / den;
            h = (dx1 * dy3 - dx3 * dy1) / den;
        }
        const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x, c = p0.x;
        const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y, f = p0.y;
        return (u, v) => {
            const w = g * u + h * v + 1;
            return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
        };
    }
    SP.squareToQuad = squareToQuad;

    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    // 戻り値：pos（画像上の x または y 座標）、val（明るさ 0–255）、sat（白飛びの割合）
    SP.extractProfile = (img, quad, opts) => {
        const { direction, channel } = opts;
        const [TL, TR, BR, BL] = quad;
        const lenU = Math.max(dist(TL, TR), dist(BL, BR));   // TL→TR の向き
        const lenV = Math.max(dist(TL, BL), dist(TR, BR));   // TL→BL の向き
        const along = direction === 'horizontal' ? lenU : lenV;
        const across = direction === 'horizontal' ? lenV : lenU;
        const nAlong = Math.max(2, Math.round(along));
        const nAcross = Math.max(1, Math.min(MAX_ACROSS, Math.round(across)));

        // 範囲を囲む長方形だけ画素を読む
        const xs = quad.map(p => p.x), ys = quad.map(p => p.y);
        const bx0 = SP.clamp(Math.floor(Math.min(...xs)) - 1, 0, img.w - 1);
        const by0 = SP.clamp(Math.floor(Math.min(...ys)) - 1, 0, img.h - 1);
        const bx1 = SP.clamp(Math.ceil(Math.max(...xs)) + 1, 0, img.w - 1);
        const by1 = SP.clamp(Math.ceil(Math.max(...ys)) + 1, 0, img.h - 1);
        const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
        const data = img.ctx.getImageData(bx0, by0, bw, bh).data;

        const weigh = channel === 'luma'
            ? (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b
            : channel === 'max'
                ? (r, g, b) => Math.max(r, g, b)
                : (r, g, b) => (r + g + b) / 3;

        const map = squareToQuad(quad);
        const val = new Float64Array(nAlong);
        const sat = new Float64Array(nAlong);
        const pos = new Float64Array(nAlong);
        const rgb = new Uint8ClampedArray(nAlong * nAcross * 3);   // グラフの上に並べる帯の画素
        let outside = 0;

        for (let i = 0; i < nAlong; i++) {
            const s = (i + 0.5) / nAlong;
            let sum = 0, nSat = 0, n = 0;
            for (let j = 0; j < nAcross; j++) {
                const t = (j + 0.5) / nAcross;
                const p = direction === 'horizontal' ? map(s, t) : map(t, s);
                const fx = p.x - bx0 - 0.5, fy = p.y - by0 - 0.5;   // 画素の中心に合わせる
                const x0 = Math.floor(fx), y0 = Math.floor(fy);
                if (x0 < 0 || y0 < 0 || x0 + 1 >= bw || y0 + 1 >= bh) { outside++; continue; }
                const ax = fx - x0, ay = fy - y0;
                const i00 = (y0 * bw + x0) * 4, i10 = i00 + 4, i01 = i00 + bw * 4, i11 = i01 + 4;
                const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
                const r = data[i00] * w00 + data[i10] * w10 + data[i01] * w01 + data[i11] * w11;
                const g = data[i00 + 1] * w00 + data[i10 + 1] * w10 + data[i01 + 1] * w01 + data[i11 + 1] * w11;
                const b = data[i00 + 2] * w00 + data[i10 + 2] * w10 + data[i01 + 2] * w01 + data[i11 + 2] * w11;
                const k = (i * nAcross + j) * 3;
                rgb[k] = r; rgb[k + 1] = g; rgb[k + 2] = b;
                sum += weigh(r, g, b);
                // 白飛び：最も近い画素のどれかの色が 250 以上
                const near = (ay < 0.5 ? (ax < 0.5 ? i00 : i10) : (ax < 0.5 ? i01 : i11));
                if (data[near] >= SAT_LEVEL || data[near + 1] >= SAT_LEVEL || data[near + 2] >= SAT_LEVEL) nSat++;
                n++;
            }
            val[i] = n ? sum / n : NaN;
            sat[i] = n ? nSat / n : 0;
            // 波長の軸の座標：範囲の中心線上の点の x（水平）または y（垂直）
            const c = direction === 'horizontal' ? map(s, 0.5) : map(0.5, s);
            pos[i] = direction === 'horizontal' ? c.x : c.y;
        }

        // 位置が小さい順に並べる（範囲が逆向きに置かれても同じ結果にする）
        let rising = 0;
        for (let i = 1; i < nAlong; i++) rising += pos[i] > pos[i - 1] ? 1 : -1;
        let strip = rgb;
        if (rising < 0) {
            pos.reverse(); val.reverse(); sat.reverse();
            strip = new Uint8ClampedArray(rgb.length);
            const row = nAcross * 3;
            for (let i = 0; i < nAlong; i++) strip.set(rgb.subarray(i * row, (i + 1) * row), (nAlong - 1 - i) * row);
        }
        let monotonic = true;
        for (let i = 1; i < nAlong; i++) if (!(pos[i] > pos[i - 1])) { monotonic = false; break; }

        return {
            pos, val, sat, monotonic, outsideRatio: outside / (nAlong * nAcross),
            strip: { pos, rgb: strip, nAlong, nAcross }
        };
    };

    // 2 つの分布を、共通の位置（1 px 刻み）に並べ直す
    SP.alignProfiles = (a, b) => {
        const start = Math.ceil(Math.max(a.pos[0], b.pos[0]));
        const end = Math.floor(Math.min(a.pos[a.pos.length - 1], b.pos[b.pos.length - 1]));
        if (end - start < 2) return null;
        const n = end - start + 1;
        const pos = new Float64Array(n), va = new Float64Array(n), vb = new Float64Array(n);
        const sa = new Float64Array(n), sb = new Float64Array(n);
        for (let k = 0; k < n; k++) {
            const x = start + k;
            pos[k] = x;
            va[k] = SP.interp(a.pos, a.val, x);
            vb[k] = SP.interp(b.pos, b.val, x);
            sa[k] = SP.interp(a.pos, a.sat, x);
            sb[k] = SP.interp(b.pos, b.sat, x);
        }
        return { pos, a: va, b: vb, satA: sa, satB: sb };
    };
})(window.SP);
