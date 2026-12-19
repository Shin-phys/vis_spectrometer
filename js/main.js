// 画面の操作をまとめる（最後に読み込む）
(function (SP) {
    'use strict';

    const $ = SP.$;
    const MIN_REF = 3;   // 参照光がこれより暗い位置では吸光度を計算しない

    document.addEventListener('DOMContentLoaded', init);

    function init() {
        if (typeof Chart === 'undefined') {
            document.body.insertAdjacentHTML('afterbegin',
                '<p class="fatal">グラフの部品（Chart.js）を読み込めませんでした。インターネットにつながっているか確かめて、ページを読み込み直してください。</p>');
        }
        SP.loadState();
        initTheme();
        bindControls();
        SP.fillPresetList();
        SP.setupGuide();
        SP.setupStripEvents();
        if (typeof Chart !== 'undefined') SP.initChart();
        setupUpload('primary');
        setupUpload('secondary');
        SP.setupPreviewEvents('primary', liveUpdate, afterEdit);
        SP.setupPreviewEvents('secondary', liveUpdate, afterEdit);
        syncControls();
        SP.renderCalibration();
        SP.renderGuide();
        updateSteps();
        window.addEventListener('resize', SP.debounce(() => { SP.redrawPreviews(); SP.redrawChart(); }, 150));
    }

    // ===== 明るさ（ライト・ダーク） =====
    function initTheme() {
        const btn = $('theme-btn');
        const saved = SP.store.get('visSpectrometer.theme', null);
        const dark = saved ? saved === 'dark' : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        setTheme(dark ? 'dark' : 'light');
        btn.addEventListener('click', () => {
            const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
            setTheme(next);
            SP.store.set('visSpectrometer.theme', next);
        });
    }
    function setTheme(t) {
        document.documentElement.dataset.theme = t;
        $('theme-btn').textContent = t === 'dark' ? '☀️' : '🌙';
        SP.applyChartTheme();
    }

    // ===== 操作パネル =====
    function bindControls() {
        const st = SP.state;
        document.querySelectorAll('input[name="mode"]').forEach(r => r.addEventListener('change', (e) => {
            st.mode = e.target.value;
            SP.setPickMode(false);
            syncControls();
            SP.ensureRois();
            refresh();
        }));
        $('direction').addEventListener('change', (e) => {
            st.direction = e.target.value;
            SP.swapRoisForDirection();
            refresh();
        });
        $('shape').addEventListener('change', (e) => {
            st.shape = e.target.value;
            SP.redrawPreviews();
            SP.saveState();
        });
        $('reset-roi-btn').addEventListener('click', () => {
            for (const key of SP.MODES[st.mode].rois) delete st.rois[st.mode][key];
            SP.ensureRois(false);
            refresh();
        });
        $('channel').addEventListener('change', (e) => { st.channel = e.target.value; refresh(); });
        $('smooth').addEventListener('change', (e) => { st.smooth = parseInt(e.target.value, 10) || 1; refresh(); });
        $('dark').addEventListener('change', (e) => { st.dark = Math.max(0, parseFloat(e.target.value) || 0); refresh(); });
        $('show-intensity').addEventListener('change', (e) => { st.showIntensity = e.target.checked; SP.renderChart(); SP.saveState(); });
        $('bright-strip').addEventListener('change', (e) => { st.brightStrip = e.target.checked; SP.redrawChart(); SP.saveState(); });

        $('add-point-btn').addEventListener('click', () => {
            if (!st.result) { SP.toast('先に写真を選んで、グラフを出してください。', 'warn'); return; }
            SP.setPickMode(!st.pickMode);
            if (st.pickMode) $('card-result').scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        $('pick-cancel').addEventListener('click', () => SP.setPickMode(false));
        $('add-manual-btn').addEventListener('click', () => SP.addCalibPoint(NaN));
        $('calib-order').addEventListener('change', (e) => { st.calib.order = e.target.checked ? 2 : 1; SP.onCalibChanged(); });
        $('clear-calib-btn').addEventListener('click', () => {
            if (!st.calib.points.length) return;
            if (!confirm('校正の点をすべて消しますか？')) return;
            st.calib.points = [];
            st.calibTarget = null;
            SP.onCalibChanged();
        });

        $('reset-zoom-btn').addEventListener('click', SP.resetZoom);
        $('zoom-in-btn').addEventListener('click', () => SP.zoomBy(1.25));
        $('zoom-out-btn').addEventListener('click', () => SP.zoomBy(0.8));
        $('csv-btn').addEventListener('click', exportCSV);
        $('png-btn').addEventListener('click', exportPNG);
        $('help-btn').addEventListener('click', () => $('help').showModal());
    }

    // 状態を画面の部品に反映する
    function syncControls() {
        const st = SP.state;
        document.querySelectorAll('input[name="mode"]').forEach(r => { r.checked = r.value === st.mode; });
        $('direction').value = st.direction;
        $('shape').value = st.shape;
        $('channel').value = st.channel;
        $('smooth').value = String(st.smooth);
        $('dark').value = st.dark;
        $('show-intensity').checked = st.showIntensity;
        $('bright-strip').checked = st.brightStrip;
        document.querySelectorAll('.abs-only').forEach(el => el.classList.toggle('hidden', st.mode === 'single'));

        const titles = { single: 'スペクトルの写真', same: '参照と試料が並んだ写真', diff: '① 参照（ブランク）の写真' };
        $('drop-primary-title').textContent = titles[st.mode];
        $('cap-primary').textContent = titles[st.mode];
        $('drop-secondary').classList.toggle('hidden', st.mode !== 'diff');
        showPreviews();
    }

    function showPreviews() {
        const st = SP.state;
        const p = !!st.images.primary, s = !!st.images.secondary && st.mode === 'diff';
        $('wrap-primary').classList.toggle('hidden', !p);
        $('wrap-secondary').classList.toggle('hidden', !s);
        $('preview-empty').classList.toggle('hidden', p || s);
        $('preview-hint').classList.toggle('hidden', !(p || s));
        $('card-preview').classList.toggle('two', p && s);
    }

    // ===== 写真の読み込み =====
    function setupUpload(key) {
        const zone = $(`drop-${key}`);
        const input = $(`file-${key}`);
        input.addEventListener('change', () => { if (input.files.length) loadFile(input.files[0], key); input.value = ''; });
        zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
        zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
        zone.addEventListener('drop', (e) => {
            e.preventDefault();
            zone.classList.remove('dragover');
            if (e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0], key);
        });
    }

    async function loadFile(file, key) {
        const isHeic = /\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type);
        if (!file.type.startsWith('image/') && !isHeic) {
            SP.toast('画像のファイルを選んでください。', 'warn');
            return;
        }
        const label = $(`drop-${key}-name`);
        label.textContent = '読み込み中…';
        try {
            let blob = file;
            if (isHeic) {
                label.textContent = 'HEIC を変換中…（少し時間がかかります）';
                if (typeof heic2any === 'undefined') {
                    await SP.loadScript('https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js');
                }
                const out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
                blob = Array.isArray(out) ? out[0] : out;
            }
            const img = await blobToImage(blob);
            const entry = SP.makeImageEntry(img, file.name);
            setImage(key, entry);
            label.textContent = `${file.name}（${entry.w} × ${entry.h}）`;
            $(`drop-${key}`).classList.add('loaded');
        } catch (err) {
            console.error(err);
            label.textContent = '読み込めませんでした。別の形式（JPEG・PNG）で試してください。';
            SP.toast('画像を読み込めませんでした。', 'warn');
        }
    }

    function blobToImage(blob) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 0); };
            img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
            img.src = url;
        });
    }

    function setImage(key, entry) {
        const st = SP.state;
        const prev = st.images[key];
        st.images[key] = entry;
        // 大きさが同じ写真なら、範囲はそのまま使う（同じ撮り方で続けて測るとき）
        const sameSize = prev && prev.w === entry.w && prev.h === entry.h;
        if (!sameSize) {
            for (const mode of Object.keys(st.rois)) {
                for (const roiKey of Object.keys(st.rois[mode])) {
                    if (SP.imageKeyFor(mode, roiKey) === key) delete st.rois[mode][roiKey];
                }
            }
        }
        // 2 枚の写真モードで、試料の範囲は参照と同じ位置から始める
        if (key === 'secondary' && !st.rois.diff.sam && st.rois.diff.ref && st.images.primary
            && st.images.primary.w === entry.w && st.images.primary.h === entry.h && !SP.restoreRoi('diff', 'sam', entry)) {
            st.rois.diff.sam = st.rois.diff.ref.map(p => ({ ...p }));
        }
        showPreviews();
        SP.ensureRois();
        refresh();
    }

    // ===== 計算 =====
    const liveUpdate = SP.throttle(() => compute(), 120);
    function afterEdit() {
        compute();
        SP.saveState();
    }

    function refresh() {
        SP.redrawPreviews();
        compute();
        SP.saveState();
        updateSteps();
    }

    function compute() {
        const st = SP.state;
        const mode = st.mode;
        const need = SP.MODES[mode].images;
        if (!need.every(k => st.images[k])) {
            st.result = null;
            renderResult([], need.length === 2 && st.images.primary ? '② 試料の写真を選ぶと、吸光度を計算します。' : '');
            return;
        }
        SP.ensureRois();
        const opts = { direction: st.direction, channel: st.channel };
        const warns = [];
        const prof = (key) => {
            const p = SP.extractProfile(st.images[SP.imageKeyFor(mode, key)], st.rois[mode][key], opts);
            if (!p.monotonic) warns.push(`${SP.ROI_STYLE[key].label}の範囲が大きく傾いています。「波長が並ぶ向き」が写真と合っているか確かめてください。`);
            if (p.outsideRatio > 0.02) warns.push(`${SP.ROI_STYLE[key].label}の範囲が写真からはみ出しています。`);
            return p;
        };
        const sub = (arr) => SP.movingAverage(Array.from(arr, v => v - st.dark), st.smooth);

        if (mode === 'single') {
            const p = prof('sam');
            const sam = sub(p.val);
            st.result = { kind: 'intensity', pos: p.pos, sam, satSam: p.sat, strips: [{ ...p.strip, label: '' }] };
            satWarn(p.sat, 'この範囲', warns);
            darkWarn(sam, 'スペクトル', warns);
        } else {
            const ref = prof('ref'), sam = prof('sam');
            const al = SP.alignProfiles(ref, sam);
            if (!al) {
                st.result = null;
                renderResult([...warns, '参照と試料の範囲が、波長の向きに重なっていません。2 つの範囲の位置（左右）をそろえてください。']);
                return;
            }
            const I0 = sub(al.a), I = sub(al.b);
            const abs = new Float64Array(I0.length);
            for (let i = 0; i < I0.length; i++) {
                abs[i] = I0[i] >= MIN_REF ? -Math.log10(Math.max(I[i], 0.5) / I0[i]) : NaN;
            }
            st.result = {
                kind: 'absorbance', pos: al.pos, ref: I0, sam: I, abs,
                strips: [{ ...ref.strip, label: '参照' }, { ...sam.strip, label: '試料' }]
            };
            satWarn(al.satA, '参照', warns);
            satWarn(al.satB, '試料', warns);
            darkWarn(I0, '参照', warns);
            const gaps = abs.filter(v => !Number.isFinite(v)).length;
            if (gaps > abs.length * 0.05) warns.push(`参照の光が暗い位置（強度 ${MIN_REF} 未満）は吸光度を計算していません（グラフの途切れ）。`);
        }
        renderResult(warns);
    }

    function satWarn(sat, name, warns) {
        let n = 0;
        for (const s of sat) if (s > 0.2) n++;
        if (n > sat.length * 0.01) {
            warns.push(`${name}の ${Math.round((n / sat.length) * 100)}% の位置で白飛び（255 に張り付き）しています。露出を下げて撮ると正確になります。`);
        }
    }
    function darkWarn(arr, name, warns) {
        let mx = 0;
        for (const v of arr) if (v > mx) mx = v;
        if (mx < 25) warns.push(`${name}がとても暗い（最大 ${mx.toFixed(0)}）ため、結果がばらつきやすくなります。`);
    }

    function renderResult(warns, emptyMsg) {
        const st = SP.state;
        SP.renderChart();
        const ul = $('warnings');
        ul.innerHTML = warns.map(w => `<li>⚠ ${w}</li>`).join('') + (emptyMsg ? `<li class="info">${emptyMsg}</li>` : '');
        $('csv-btn').disabled = !st.result;
        $('png-btn').disabled = !st.result;
        $('summary').innerHTML = summaryText();
        updateSteps();
    }

    // 結果のひとこと（最大の位置など）
    function summaryText() {
        const r = SP.state.result;
        if (!r) return '';
        const cal = SP.isCalibrated();
        const where = (i) => (cal ? `λ = ${SP.pxToNm(r.pos[i]).toFixed(1)} nm` : `x = ${r.pos[i].toFixed(0)} px`);
        const arr = r.kind === 'intensity' ? r.sam : r.abs;
        let best = -1;
        for (let i = 0; i < arr.length; i++) if (Number.isFinite(arr[i]) && (best < 0 || arr[i] > arr[best])) best = i;
        if (best < 0) return '';
        return r.kind === 'intensity'
            ? `いちばん明るい位置：<b>${where(best)}</b>（強度 ${arr[best].toFixed(0)}）`
            : `吸光度が最大：<b>A = ${arr[best].toFixed(3)}</b>（${where(best)}）`;
    }

    // 校正が変わったとき
    SP.onCalibChanged = () => {
        SP.renderCalibration();
        SP.renderGuide();
        SP.renderChart();
        $('summary').innerHTML = summaryText();
        SP.saveState();
        updateSteps();
    };

    // ===== 手順の表示 =====
    function updateSteps() {
        const st = SP.state;
        const need = SP.MODES[st.mode].images;
        const done = {
            1: true,
            2: need.every(k => st.images[k]),
            3: !!st.result,
            4: SP.isCalibrated(),
            5: false
        };
        document.querySelectorAll('.steps li').forEach(li => {
            li.classList.toggle('done', !!done[li.dataset.step]);
        });
    }

    // ===== 保存 =====
    function exportCSV() {
        const st = SP.state;
        const r = st.result;
        if (!r) return;
        const cal = SP.isCalibrated();
        const axis = st.direction === 'horizontal' ? 'x' : 'y';
        const head = [`position_${axis}_px`];
        if (cal) head.push('wavelength_nm');
        const rows = [head.concat(r.kind === 'intensity' ? ['intensity'] : ['ref_I0', 'sample_I', 'absorbance']).join(',')];
        const f = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '');
        for (let i = 0; i < r.pos.length; i++) {
            const row = [f(r.pos[i], 1)];
            if (cal) row.push(f(SP.pxToNm(r.pos[i]), 2));
            if (r.kind === 'intensity') row.push(f(r.sam[i], 2));
            else row.push(f(r.ref[i], 2), f(r.sam[i], 2), f(r.abs[i], 4));
            rows.push(row.join(','));
        }
        const name = r.kind === 'intensity' ? 'spectrum' : 'absorbance';
        SP.download(new Blob([rows.join('\r\n') + '\r\n'], { type: 'text/csv' }), `${name}_${SP.stamp()}.csv`);
        markSaved();
    }

    function exportPNG() {
        const url = SP.chartImage();
        if (!url) return;
        // 背景を塗ってから保存（透明だと貼り付け先で見えにくい）
        const img = new Image();
        img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.width; c.height = img.height;
            const ctx = c.getContext('2d');
            ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#fff';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(img, 0, 0);
            c.toBlob((b) => { SP.download(b, `graph_${SP.stamp()}.png`); markSaved(); });
        };
        img.src = url;
    }

    function markSaved() {
        document.querySelector('.steps li[data-step="5"]').classList.add('done');
    }
})(window.SP);
