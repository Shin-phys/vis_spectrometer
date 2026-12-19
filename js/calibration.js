// 波長の校正：画像上の位置 (px) → 波長 (nm)
// 点が 2 つ以上で 1 次式、3 つ以上なら 2 次式も選べる（最小二乗法）
(function (SP) {
    'use strict';

    // よく使う輝線（候補として表示）
    SP.LINE_PRESETS = [
        { wl: 404.7, note: '水銀（蛍光灯）紫' },
        { wl: 435.8, note: '水銀（蛍光灯）青' },
        { wl: 487.7, note: '蛍光灯の蛍光体 青緑' },
        { wl: 546.1, note: '水銀（蛍光灯）緑' },
        { wl: 578.0, note: '水銀 黄（2 本が重なる）' },
        { wl: 611.6, note: '蛍光灯の蛍光体 赤' },
        { wl: 656.3, note: '水素 Hα 赤' },
        { wl: 486.1, note: '水素 Hβ 青緑' },
        { wl: 589.3, note: 'ナトリウム D 線 黄' },
        { wl: 405, note: 'レーザー 紫' },
        { wl: 532, note: 'レーザー 緑' },
        { wl: 650, note: 'レーザー 赤' }
    ];

    // 小さな連立方程式（ガウスの消去法）
    function solve(A, b) {
        const n = b.length;
        const M = A.map((row, i) => [...row, b[i]]);
        for (let c = 0; c < n; c++) {
            let piv = c;
            for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
            if (Math.abs(M[piv][c]) < 1e-12) return null;
            [M[c], M[piv]] = [M[piv], M[c]];
            for (let r = 0; r < n; r++) {
                if (r === c) continue;
                const f = M[r][c] / M[c][c];
                for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
            }
        }
        return M.map((row, i) => row[n] / row[i]);
    }

    // 有効な点で式を求める。数値の大きさをそろえるため位置は中心からのずれで計算する
    SP.fitCalibration = () => {
        const cal = SP.state.calib;
        const pts = cal.points.filter(p => Number.isFinite(p.pos) && Number.isFinite(p.wl));
        let order = cal.order === 2 && pts.length >= 3 ? 2 : 1;
        if (pts.length < 2 || new Set(pts.map(p => Math.round(p.pos * 10))).size < 2) {
            cal.coef = null;
            return { ok: false, n: pts.length };
        }
        const p0 = pts.reduce((s, p) => s + p.pos, 0) / pts.length;
        const nTerm = order + 1;
        const A = Array.from({ length: nTerm }, () => new Array(nTerm).fill(0));
        const b = new Array(nTerm).fill(0);
        for (const p of pts) {
            const x = p.pos - p0;
            const pw = [1, x, x * x];
            for (let i = 0; i < nTerm; i++) {
                b[i] += pw[i] * p.wl;
                for (let j = 0; j < nTerm; j++) A[i][j] += pw[i] * pw[j];
            }
        }
        const c = solve(A, b);
        if (!c) { cal.coef = null; return { ok: false, n: pts.length }; }
        cal.coef = { p0, c: [c[0], c[1], order === 2 ? c[2] : 0], order };
        const res = pts.map(p => p.wl - SP.pxToNm(p.pos));
        const rms = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / res.length);
        return { ok: true, n: pts.length, order, rms, residuals: res, exact: pts.length === nTerm };
    };

    SP.pxToNm = (pos) => {
        const k = SP.state.calib.coef;
        if (!k) return NaN;
        const x = pos - k.p0;
        return k.c[0] + k.c[1] * x + k.c[2] * x * x;
    };

    SP.isCalibrated = () => !!SP.state.calib.coef;

    // 1 px あたりの nm（分解能の目安）
    SP.nmPerPx = (pos) => {
        const k = SP.state.calib.coef;
        if (!k) return NaN;
        return k.c[1] + 2 * k.c[2] * (pos - k.p0);
    };

    // ===== 校正の表 =====
    SP.renderCalibration = () => {
        const st = SP.state;
        const body = SP.$('calib-rows');
        body.innerHTML = '';
        const target = SP.state.calibTarget;
        st.calib.points.forEach((p, i) => {
            const tr = document.createElement('tr');
            if (p === target) tr.classList.add('target');
            tr.innerHTML = `
                <td class="num">${i + 1}</td>
                <td><input type="number" step="0.1" inputmode="decimal" class="cal-pos" value="${Number.isFinite(p.pos) ? p.pos.toFixed(1) : ''}" aria-label="位置 ${i + 1}"></td>
                <td><input type="number" step="0.1" inputmode="decimal" class="cal-wl" list="wl-presets" placeholder="例 546.1" value="${Number.isFinite(p.wl) ? p.wl : ''}" aria-label="波長 ${i + 1}"></td>
                <td class="num res"></td>
                <td><button class="icon-btn" title="この点を消す" aria-label="点 ${i + 1} を消す">×</button></td>`;
            tr.querySelector('.cal-pos').addEventListener('change', (e) => {
                p.pos = parseFloat(e.target.value); SP.onCalibChanged();
            });
            const wlIn = tr.querySelector('.cal-wl');
            const choose = () => { if (SP.state.calibTarget !== p) { SP.state.calibTarget = p; markTarget(); } };
            wlIn.addEventListener('focus', choose);
            tr.querySelector('.cal-pos').addEventListener('focus', choose);
            wlIn.addEventListener('change', (e) => {
                p.wl = parseFloat(e.target.value); SP.onCalibChanged();
            });
            tr.querySelector('.icon-btn').addEventListener('click', () => {
                st.calib.points.splice(i, 1); SP.onCalibChanged();
            });
            body.appendChild(tr);
        });
        SP.$('calib-empty').classList.toggle('hidden', st.calib.points.length > 0);

        const fit = SP.fitCalibration();
        const status = SP.$('calib-status');
        const order2 = SP.$('calib-order');
        order2.disabled = st.calib.points.length < 3;
        order2.checked = st.calib.order === 2;
        if (fit.ok) {
            const k = st.calib.coef;
            const slope = k.c[1];
            let txt = `校正済み：λ = ${k.c[0].toFixed(1)} ${slope >= 0 ? '+' : '−'} ${Math.abs(slope).toFixed(4)}×(x − ${k.p0.toFixed(0)})`;
            if (k.order === 2) txt += ` ${k.c[2] >= 0 ? '+' : '−'} ${Math.abs(k.c[2]).toExponential(2)}×(x − ${k.p0.toFixed(0)})²`;
            txt += `　（1 px ≈ ${Math.abs(slope).toFixed(2)} nm）`;
            if (!fit.exact) txt += `　ずれの大きさ（RMS）${fit.rms.toFixed(2)} nm`;
            status.textContent = txt;
            status.className = 'calib-status ok';
            if (!fit.exact) {
                body.querySelectorAll('tr').forEach((tr, i) => {
                    const p = st.calib.points[i];
                    if (Number.isFinite(p.pos) && Number.isFinite(p.wl)) {
                        tr.querySelector('.res').textContent = (p.wl - SP.pxToNm(p.pos)).toFixed(1);
                    }
                });
            }
        } else {
            status.textContent = fit.n < 2
                ? '未校正：横軸は画像上の位置 (px) です。輝線を 2 本以上登録すると波長 (nm) になります。'
                : '位置が同じ点しかないため、校正できません。';
            status.className = 'calib-status';
        }
        SP.$('calib-col-res').classList.toggle('hidden', !(fit.ok && !fit.exact));
        body.querySelectorAll('.res').forEach(td => td.classList.toggle('hidden', !(fit.ok && !fit.exact)));
    };

    // 選んでいる行の色だけ変える（表を作り直さない）
    function markTarget() {
        const t = SP.state.calibTarget;
        SP.$('calib-rows').querySelectorAll('tr').forEach((tr, i) => {
            tr.classList.toggle('target', SP.state.calib.points[i] === t);
        });
        SP.renderGuide();
    }

    SP.addCalibPoint = (pos, wl) => {
        const p = { pos, wl: Number.isFinite(wl) ? wl : NaN };
        SP.state.calib.points.push(p);
        SP.state.calib.points.sort((a, b) => (a.pos || 0) - (b.pos || 0));
        SP.state.calibTarget = p;
        SP.onCalibChanged();
    };

    SP.fillPresetList = () => {
        const dl = SP.$('wl-presets');
        dl.innerHTML = SP.LINE_PRESETS
            .map(p => `<option value="${p.wl}">${p.wl} nm ${p.note}</option>`).join('');
    };
})(window.SP);
