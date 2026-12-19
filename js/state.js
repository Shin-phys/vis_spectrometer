// アプリ全体の状態と、ブラウザへの保存
(function (SP) {
    'use strict';

    const STORE_KEY = 'visSpectrometer.v2';

    // 測定の種類ごとに使う範囲（ROI）。ref = 参照光（ブランク）、sam = 試料
    SP.MODES = {
        single: { label: '発光スペクトル（強度）', rois: ['sam'], images: ['primary'] },
        same: { label: '吸光度（1 枚の写真に参照と試料）', rois: ['ref', 'sam'], images: ['primary'] },
        diff: { label: '吸光度（参照と試料を別々の写真で）', rois: ['ref', 'sam'], images: ['primary', 'secondary'] }
    };

    SP.ROI_STYLE = {
        sam: { label: '試料', color: '#22c55e' },
        ref: { label: '参照', color: '#3b82f6' }
    };

    SP.state = {
        mode: 'single',          // 'single' | 'same' | 'diff'
        direction: 'horizontal', // 波長が並ぶ向き 'horizontal' | 'vertical'
        shape: 'rect',           // 'rect'（長方形＋回転）| 'free'（4 隅を自由に）
        channel: 'mean',         // 明るさの計算 'mean' | 'luma' | 'max'
        smooth: 1,               // 移動平均の点数（1 = なし）
        dark: 0,                 // 黒レベル（真っ暗なときの値）
        showIntensity: false,    // 吸光度のとき、参照・試料の強度も表示
        brightStrip: true,       // グラフの上の帯を明るく表示（表示だけ。計算には使わない）
        guideOpen: false,        // 蛍光灯の見本を表示
        calibTarget: null,       // 見本をタップしたとき波長を入れる校正の点
        images: { primary: null, secondary: null },
        // 範囲は画像の座標 [TL, TR, BR, BL]
        rois: { single: {}, same: {}, diff: {} },
        calib: { points: [], order: 1, coef: null },
        result: null,
        pickMode: false
    };

    // diff モードでは ref は 1 枚目、sam は 2 枚目の画像に置く
    SP.imageKeyFor = (mode, roiKey) => (mode === 'diff' && roiKey === 'sam' ? 'secondary' : 'primary');

    // 保存するもの：設定・校正・範囲（画像の大きさに対する割合）
    SP.saveState = () => {
        const st = SP.state;
        const roisRel = {};
        for (const mode of Object.keys(st.rois)) {
            roisRel[mode] = {};
            for (const key of Object.keys(st.rois[mode])) {
                const img = st.images[SP.imageKeyFor(mode, key)];
                if (!img) continue;
                roisRel[mode][key] = st.rois[mode][key].map(p => ({ x: p.x / img.w, y: p.y / img.h }));
            }
        }
        const prev = SP.store.get(STORE_KEY, {});
        const merged = { ...(prev.roisRel || {}), ...mergeRel(prev.roisRel || {}, roisRel) };
        SP._savedRoisRel = merged;
        SP.store.set(STORE_KEY, {
            mode: st.mode, direction: st.direction, shape: st.shape,
            channel: st.channel, smooth: st.smooth, dark: st.dark, showIntensity: st.showIntensity, brightStrip: st.brightStrip,
            calib: { points: st.calib.points, order: st.calib.order },
            roisRel: merged
        });
    };

    function mergeRel(prev, cur) {
        const out = {};
        for (const mode of Object.keys(cur)) out[mode] = { ...(prev[mode] || {}), ...cur[mode] };
        return out;
    }

    SP.loadState = () => {
        const saved = SP.store.get(STORE_KEY, null);
        if (!saved) return;
        const st = SP.state;
        for (const k of ['mode', 'direction', 'shape', 'channel', 'smooth', 'dark', 'showIntensity', 'brightStrip']) {
            if (saved[k] !== undefined) st[k] = saved[k];
        }
        if (!SP.MODES[st.mode]) st.mode = 'single';
        if (saved.calib && Array.isArray(saved.calib.points)) {
            st.calib.points = saved.calib.points.filter(p => Number.isFinite(p.pos));
            st.calib.order = saved.calib.order === 2 ? 2 : 1;
        }
        SP._savedRoisRel = saved.roisRel || {};
    };

    // 保存してある範囲（割合）を、いまの画像の座標に戻す
    SP.restoreRoi = (mode, key, img) => {
        const rel = SP._savedRoisRel && SP._savedRoisRel[mode] && SP._savedRoisRel[mode][key];
        if (!rel || rel.length !== 4) return null;
        return rel.map(p => ({ x: p.x * img.w, y: p.y * img.h }));
    };
})(window.SP);
