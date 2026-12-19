// 結果のグラフ（Chart.js）
(function (SP) {
    'use strict';

    let chart = null;

    const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

    // 校正済みなら、グラフの下に波長の色の帯を描く
    const spectrumBand = {
        id: 'spectrumBand',
        afterDraw(c) {
            if (!SP.isCalibrated() || !SP.state.result) return;
            const { ctx, chartArea: a, scales: { x } } = c;
            const h = 8;
            ctx.save();
            for (let px = Math.floor(a.left); px < a.right; px++) {
                const wl = x.getValueForPixel(px + 0.5);
                if (wl < 380 || wl > 780) continue;
                ctx.fillStyle = SP.wavelengthToRGB(wl);
                ctx.fillRect(px, a.bottom - h, 1, h);
            }
            ctx.restore();
        }
    };

    // 校正に使った点に縦線を引く
    const calibMarks = {
        id: 'calibMarks',
        afterDatasetsDraw(c) {
            const pts = SP.state.calib.points.filter(p => Number.isFinite(p.pos));
            if (!pts.length || !SP.state.result) return;
            const { ctx, chartArea: a, scales: { x } } = c;
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = css('--accent');
            ctx.fillStyle = css('--accent');
            ctx.font = '11px system-ui, sans-serif';
            ctx.textAlign = 'center';
            pts.forEach((p, i) => {
                const xv = SP.isCalibrated() ? SP.pxToNm(p.pos) : p.pos;
                const px = x.getPixelForValue(xv);
                if (px < a.left || px > a.right) return;
                ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke();
                ctx.fillText(`${i + 1}${Number.isFinite(p.wl) ? `: ${p.wl}` : ''}`, px, a.top + 11);
            });
            ctx.restore();
        }
    };

    // 上段の帯をグラフと一緒に描き直す。カーソルの縦線もグラフに引く
    const stripSync = {
        id: 'stripSync',
        afterDatasetsDraw(c) {
            const hx = SP._hoverPx;
            const a = c.chartArea;
            if (hx === null || !SP.state.result || hx < a.left || hx > a.right) return;
            const ctx = c.ctx;
            ctx.save();
            ctx.strokeStyle = css('--muted');
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(hx + 0.5, a.top); ctx.lineTo(hx + 0.5, a.bottom); ctx.stroke();
            ctx.restore();
        },
        afterDraw(c) { SP.drawStrip(c); }
    };

    SP.initChart = () => {
        const canvas = SP.$('spectrum-chart');
        Chart.defaults.font.family = "system-ui, 'Hiragino Sans', 'Yu Gothic UI', Meiryo, sans-serif";
        chart = new Chart(canvas.getContext('2d'), {
            type: 'line',
            data: { datasets: [] },
            plugins: [spectrumBand, calibMarks, stripSync],
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                parsing: false,
                normalized: true,
                elements: { point: { radius: 0, hitRadius: 6, hoverRadius: 3 }, line: { borderWidth: 1.8, tension: 0 } },
                interaction: { mode: 'nearest', axis: 'x', intersect: false },
                scales: {
                    x: { type: 'linear', title: { display: true, text: '画像上の位置 x (px)' } },
                    y: { title: { display: true, text: '強度' } },
                    y2: { display: false, position: 'right', min: 0, max: 255, grid: { drawOnChartArea: false }, title: { display: true, text: '強度 (0–255)' } }
                },
                onClick: (e) => { if (SP.state.pickMode) SP.pickAtPixel(e.x); },
                onHover: (e) => {
                    const nx = e.type === 'mouseout' ? null : e.x;
                    if (nx !== SP._hoverPx) { SP._hoverPx = nx; SP.drawStrip(chart); }
                },
                plugins: {
                    legend: { labels: { boxWidth: 14 } },
                    tooltip: {
                        callbacks: {
                            title: (items) => {
                                if (!items.length) return '';
                                const x = items[0].parsed.x;
                                return SP.isCalibrated() ? `λ = ${x.toFixed(1)} nm` : `x = ${x.toFixed(0)} px`;
                            },
                            label: (it) => `${it.dataset.label}: ${Number.isFinite(it.parsed.y) ? it.parsed.y.toFixed(it.dataset.yAxisID === 'y2' || SP.state.result?.kind === 'intensity' ? 1 : 3) : '—'}`
                        }
                    },
                    zoom: {
                        pan: { enabled: true, mode: 'xy', modifierKey: 'shift' },
                        zoom: {
                            wheel: { enabled: false },
                            pinch: { enabled: true },
                            drag: { enabled: true, backgroundColor: 'rgba(59,130,246,0.25)' },
                            mode: 'xy'
                        }
                    }
                }
            }
        });
        SP.applyChartTheme();
    };

    SP.applyChartTheme = () => {
        if (!chart) return;
        const text = css('--text'), grid = css('--grid');
        Chart.defaults.color = text;
        for (const id of ['x', 'y', 'y2']) {
            const s = chart.options.scales[id];
            s.ticks = { ...(s.ticks || {}), color: text };
            s.title.color = text;
            s.grid = { ...(s.grid || {}), color: grid };
        }
        chart.options.plugins.legend.labels.color = text;
        chart.update('none');
    };

    // ===== 結果を描く =====
    SP.renderChart = () => {
        const st = SP.state;
        const r = st.result;
        if (!chart) return;
        const cal = SP.isCalibrated();
        const X = (p) => (cal ? SP.pxToNm(p) : p);
        // 波長が位置と逆向きに増えるときは、λ が左から右へ増えるように並べ替える
        const flip = r && cal && r.pos.length > 1 && X(r.pos[1]) < X(r.pos[0]);
        const pts = (ys) => {
            const a = Array.from(r.pos, (p, i) => ({ x: X(p), y: Number.isFinite(ys[i]) ? ys[i] : null }));
            return flip ? a.reverse() : a;
        };
        const ds = [];
        if (!r) {
            chart.data.datasets = [];
            chart.update('none');
            return;
        }
        if (r.kind === 'intensity') {
            ds.push({ label: '強度', data: pts(r.sam), borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.12)', fill: true, yAxisID: 'y' });
            chart.options.scales.y.title.text = '強度 (0–255)';
            chart.options.scales.y2.display = false;
        } else {
            ds.push({ label: '吸光度 A', data: pts(r.abs), borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.12)', fill: true, yAxisID: 'y', spanGaps: false });
            chart.options.scales.y.title.text = '吸光度 A = −log₁₀(I / I₀)';
            if (st.showIntensity) {
                ds.push({ label: '参照 I₀', data: pts(r.ref), borderColor: 'rgba(59,130,246,0.8)', borderWidth: 1, borderDash: [5, 3], yAxisID: 'y2' });
                ds.push({ label: '試料 I', data: pts(r.sam), borderColor: 'rgba(34,197,94,0.85)', borderWidth: 1, borderDash: [5, 3], yAxisID: 'y2' });
            }
            chart.options.scales.y2.display = !!st.showIntensity;
        }
        chart.data.datasets = ds;
        chart.options.scales.x.title.text = cal ? '波長 λ (nm)' : '画像上の位置 ' + (st.direction === 'horizontal' ? 'x' : 'y') + ' (px)';
        chart.options.scales.x.min = undefined;
        chart.options.scales.x.max = undefined;
        chart.update('none');
    };

    SP.redrawChart = () => chart && chart.draw();
    SP.resetZoom = () => chart && chart.resetZoom();
    SP.zoomBy = (f) => chart && chart.zoom(f);
    SP.chartImage = () => chart && chart.toBase64Image('image/png', 1);

    SP.setPickMode = (on) => {
        SP.state.pickMode = on;
        SP.$('pick-banner').classList.toggle('hidden', !on);
        SP.$('add-point-btn').classList.toggle('active', on);
        SP.$('chart-stack').classList.toggle('picking', on);
        if (on) { SP.state.guideOpen = true; SP.renderGuide(); }
        if (chart) {
            chart.options.plugins.zoom.zoom.drag.enabled = !on;
            chart.update('none');
        }
    };

    // ===== 校正用にグラフ（または帯）の輝線をクリック =====
    // px：グラフのキャンバス上の x（CSS px）
    SP.pickAtPixel = (px) => {
        const st = SP.state;
        if (!st.pickMode || !st.result || !chart) return;
        const a = chart.chartArea;
        if (px < a.left || px > a.right) return;
        const r = st.result;
        const xVal = chart.scales.x.getValueForPixel(px);
        const cal = SP.isCalibrated();
        // いちばん近いデータの番号
        let best = 0, bd = Infinity;
        for (let i = 0; i < r.pos.length; i++) {
            const d = Math.abs((cal ? SP.pxToNm(r.pos[i]) : r.pos[i]) - xVal);
            if (d < bd) { bd = d; best = i; }
        }
        // 近くの山の頂上に合わせる（強度の分布で探す）
        const y = r.kind === 'intensity' ? r.sam : r.ref;
        const win = Math.max(4, Math.round(r.pos.length * 0.012));
        let top = best;
        for (let i = Math.max(1, best - win); i <= Math.min(y.length - 2, best + win); i++) {
            if (y[i] > y[top]) top = i;
        }
        let pos = r.pos[top];
        if (top > 0 && top < y.length - 1) {
            const den = y[top - 1] - 2 * y[top] + y[top + 1];
            if (den < 0) {
                const off = SP.clamp(0.5 * (y[top - 1] - y[top + 1]) / den, -0.5, 0.5);
                const j = top + off;
                const j0 = Math.floor(j);
                pos = r.pos[j0] + (j - j0) * (r.pos[j0 + 1] - r.pos[j0]);
            }
        }
        SP.setPickMode(false);
        SP.addCalibPoint(pos);
        SP.toast(`位置 ${pos.toFixed(1)} px を登録しました。見本の同じ色の線をタップすると波長が入ります。`);
    };
})(window.SP);
