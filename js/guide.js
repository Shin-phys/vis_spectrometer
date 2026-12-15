// 蛍光灯の見本：どの線が何 nm かの目安。線をタップすると、選んでいる校正の点に波長が入る
// 見本の写真といま解析している写真は撮り方が違うことがあるので、位置ではなく「色と並び方」で見比べる
(function (SP) {
    'use strict';

    // f：見本の画像の左端を 0、右端を 1 とした線の位置
    SP.SAMPLE_LINES = [
        { f: 0.022, wl: 404.7, label: '404.7', note: '水銀・紫（暗くて写らないことも）' },
        { f: 0.134, wl: 435.8, label: '435.8', note: '水銀・青紫の鋭い線', rec: true },
        { f: 0.319, wl: 487.7, label: '約488', note: '蛍光体・水色の帯（幅が広い）' },
        { f: 0.499, wl: 546.1, label: '546.1', note: '水銀・明るい緑（543.5 nm の蛍光体と重なる）', rec: true },
        { f: 0.617, wl: 578.0, label: '578', note: '水銀・黄（577 と 579 が重なる）' },
        { f: 0.732, wl: 611.6, label: '611.6', note: '蛍光体・赤の鋭い線', rec: true },
        { f: 0.868, wl: 650, label: '約650', note: '蛍光体・暗い赤' }
    ];

    SP.renderGuide = () => {
        const st = SP.state;
        SP.$('guide').classList.toggle('hidden', !st.guideOpen);
        SP.$('guide-toggle').textContent = st.guideOpen ? '蛍光灯の見本を隠す' : '蛍光灯の見本を表示';
        const used = new Set(st.calib.points.filter(p => Number.isFinite(p.wl)).map(p => p.wl));
        SP.$('guide-marks').querySelectorAll('.g-mark').forEach(el => {
            el.classList.toggle('used', used.has(parseFloat(el.dataset.wl)));
        });
        const t = currentTarget();
        SP.$('guide-target').textContent = t
            ? `いま選んでいる点：位置 ${Number.isFinite(t.pos) ? t.pos.toFixed(1) + ' px' : '（未入力）'} → 線をタップすると波長が入ります`
            : '先にグラフ（または上の帯）の山をクリックして、点を登録してください。';
    };

    // 波長を入れる点：選んでいる点、なければ波長がまだ空の点
    function currentTarget() {
        const pts = SP.state.calib.points;
        const t = SP.state.calibTarget;
        if (t && pts.includes(t)) return t;
        return pts.find(p => !Number.isFinite(p.wl)) || null;
    }

    SP.setupGuide = () => {
        const box = SP.$('guide-marks');
        // 狭い画面では 1 つおきに 2 段目へ（t2）
        box.innerHTML = SP.SAMPLE_LINES.map((l, i) => `
            <div class="g-line ${l.rec ? 'rec' : ''} ${i % 2 ? 't2' : ''}" style="left:${(l.f * 100).toFixed(1)}%"></div>
            <button type="button" class="g-mark ${l.rec ? 'rec' : ''} ${i % 2 ? 't2' : ''}" style="left:${(l.f * 100).toFixed(1)}%"
                data-wl="${l.wl}" title="${l.wl} nm ${l.note}">${l.rec ? '★' : ''}${l.label}</button>`).join('');
        box.querySelectorAll('.g-mark').forEach(btn => btn.addEventListener('click', () => {
            const wl = parseFloat(btn.dataset.wl);
            const t = currentTarget();
            if (!t) {
                SP.toast('先にグラフ（または上の帯）の山をクリックして、点を登録してください。', 'warn');
                return;
            }
            t.wl = wl;
            SP.state.calibTarget = SP.state.calib.points.find(p => !Number.isFinite(p.wl)) || null;
            const line = SP.SAMPLE_LINES.find(l => l.wl === wl);
            SP.toast(`${wl} nm（${line ? line.note : ''}）を入れました。`);
            SP.onCalibChanged();
        }));
        SP.$('guide-close').addEventListener('click', () => { SP.state.guideOpen = false; SP.renderGuide(); });
        SP.$('guide-toggle').addEventListener('click', () => {
            SP.state.guideOpen = !SP.state.guideOpen;
            SP.renderGuide();
            if (SP.state.guideOpen) SP.$('guide').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
    };
})(window.SP);
