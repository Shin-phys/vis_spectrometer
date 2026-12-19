// グラフの上段に、解析した範囲の写真を「帯」にして並べる
// 帯の横の位置はグラフの横軸とそろえる（拡大・移動・校正にも追従）
(function (SP) {
    'use strict';

    SP._hoverPx = null;   // カーソルの位置（グラフのキャンバス上の x、CSS px）

    // 帯の明るさをそろえる表（「帯を明るく表示」のとき）
    // 吸光度では参照と試料に同じ倍率をかけ、暗さを見比べられるようにする
    function lutFor(r) {
        const bright = SP.state.brightStrip;
        if (r._lut && r._lutBright === bright) return r._lut;
        const lut = new Uint8ClampedArray(256);
        let gain = 1;
        if (bright) {
            const hist = new Uint32Array(256);
            let n = 0;
            for (const s of r.strips) {
                const step = Math.max(1, Math.floor(s.rgb.length / 3 / 40000));
                for (let p = 0; p < s.rgb.length; p += 3 * step) {
                    hist[Math.max(s.rgb[p], s.rgb[p + 1], s.rgb[p + 2])]++;
                    n++;
                }
            }
            // 明るいほうから 1% の値を白近くにする
            let acc = 0, p99 = 255;
            for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.01) { p99 = v; break; } }
            gain = Math.min(8, 235 / Math.max(p99, 8));
        }
        for (let v = 0; v < 256; v++) {
            lut[v] = bright ? 255 * Math.pow(Math.min(1, (v * gain) / 255), 0.85) : v;
        }
        r._lut = lut;
        r._lutBright = bright;
        return lut;
    }

    // 横軸の値 → 写真の上の位置（校正済みなら波長 → 位置）
    function axisToPos(r) {
        const cal = SP.isCalibrated();
        let xs = Array.from(r.pos, p => (cal ? SP.pxToNm(p) : p));
        let ps = Array.from(r.pos);
        if (xs.length > 1 && xs[1] < xs[0]) { xs = xs.reverse(); ps = ps.reverse(); }
        return { xs, ps };
    }

    SP.drawStrip = (chart) => {
        const canvas = SP.$('strip-canvas');
        const r = SP.state.result;
        if (!r || !r.strips || !chart || !chart.chartArea) {
            canvas.classList.add('hidden');
            return;
        }
        canvas.classList.remove('hidden');
        const compact = window.innerWidth < 600;
        const two = r.strips.length > 1;
        const hEach = two ? (compact ? 26 : 38) : (compact ? 40 : 60);
        const gap = 3;
        const cssW = chart.width;
        const cssH = hEach * r.strips.length + gap * (r.strips.length - 1);
        const dpr = window.devicePixelRatio || 1;
        const W = Math.round(cssW * dpr), H = Math.round(cssH * dpr);
        if (canvas.width !== W || canvas.height !== H) {
            canvas.width = W; canvas.height = H;
            canvas.style.height = cssH + 'px';
        }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);

        const a = chart.chartArea;
        const L = Math.round(a.left * dpr), R = Math.round(a.right * dpr);
        const cols = R - L;
        if (cols <= 0) return;
        const { xs, ps } = axisToPos(r);
        const lut = lutFor(r);
        const xScale = chart.scales.x;

        // 各列が写真のどの位置か（どの帯でも同じ）
        const posOfCol = new Float64Array(cols);
        for (let c = 0; c < cols; c++) {
            const xv = xScale.getValueForPixel((L + c + 0.5) / dpr);
            posOfCol[c] = xv < xs[0] || xv > xs[xs.length - 1] ? NaN : SP.interp(xs, ps, xv);
        }

        r.strips.forEach((s, k) => {
            const hs = Math.round(hEach * dpr);
            const top = Math.round(k * (hEach + gap) * dpr);
            const img = ctx.createImageData(cols, hs);
            const d = img.data;
            const p0 = s.pos[0], p1 = s.pos[s.nAlong - 1];
            const jOf = new Int32Array(hs);
            for (let y = 0; y < hs; y++) jOf[y] = Math.min(s.nAcross - 1, Math.floor(((y + 0.5) / hs) * s.nAcross));
            for (let c = 0; c < cols; c++) {
                const pv = posOfCol[c];
                let i = -1;
                if (Number.isFinite(pv) && pv >= p0 && pv <= p1) {
                    // 位置 → 帯の番号（位置はほぼ等間隔なので、近くを探して合わせる）
                    let g = Math.round(((pv - p0) / (p1 - p0)) * (s.nAlong - 1));
                    g = SP.clamp(g, 0, s.nAlong - 1);
                    while (g > 0 && s.pos[g] > pv) g--;
                    while (g < s.nAlong - 1 && s.pos[g + 1] <= pv) g++;
                    i = (g < s.nAlong - 1 && pv - s.pos[g] > s.pos[g + 1] - pv) ? g + 1 : g;
                }
                for (let y = 0; y < hs; y++) {
                    const o = (y * cols + c) * 4;
                    if (i < 0) { d[o] = 20; d[o + 1] = 20; d[o + 2] = 24; d[o + 3] = 255; continue; }
                    const src = (i * s.nAcross + jOf[y]) * 3;
                    d[o] = lut[s.rgb[src]]; d[o + 1] = lut[s.rgb[src + 1]]; d[o + 2] = lut[s.rgb[src + 2]]; d[o + 3] = 255;
                }
            }
            ctx.putImageData(img, L, top);

            // 名前（参照・試料）を左の余白に
            if (s.label) {
                ctx.save();
                ctx.scale(dpr, dpr);
                ctx.font = '600 11px system-ui, sans-serif';
                ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
                ctx.textAlign = 'right';
                ctx.textBaseline = 'middle';
                ctx.fillText(s.label, a.left - 6, k * (hEach + gap) + hEach / 2);
                ctx.restore();
            }
        });

        // カーソルの縦線
        const hx = SP._hoverPx;
        if (hx !== null && hx >= a.left && hx <= a.right) {
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(hx + 0.5, 0); ctx.lineTo(hx + 0.5, cssH); ctx.stroke();
            ctx.restore();
        }
    };

    SP.setupStripEvents = () => {
        const canvas = SP.$('strip-canvas');
        const xOf = (e) => e.clientX - canvas.getBoundingClientRect().left;
        canvas.addEventListener('pointermove', (e) => {
            SP._hoverPx = xOf(e);
            SP.redrawChart();
        });
        canvas.addEventListener('pointerleave', () => {
            SP._hoverPx = null;
            SP.redrawChart();
        });
        canvas.addEventListener('click', (e) => {
            if (SP.state.pickMode) SP.pickAtPixel(xOf(e));
        });
    };
})(window.SP);
