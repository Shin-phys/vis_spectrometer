// 共通の小さな道具（ほかのファイルより先に読み込む）
window.SP = window.SP || {};

(function (SP) {
    'use strict';

    SP.$ = (id) => document.getElementById(id);

    SP.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    SP.debounce = (fn, ms) => {
        let t = null;
        return (...args) => {
            clearTimeout(t);
            t = setTimeout(() => fn(...args), ms);
        };
    };

    // 一定時間に 1 回だけ実行（最後の呼び出しは必ず実行する）
    SP.throttle = (fn, ms) => {
        let last = 0, timer = null, lastArgs = null;
        return (...args) => {
            lastArgs = args;
            const now = performance.now();
            if (now - last >= ms) {
                last = now;
                fn(...args);
            } else if (!timer) {
                timer = setTimeout(() => {
                    timer = null;
                    last = performance.now();
                    fn(...lastArgs);
                }, ms - (now - last));
            }
        };
    };

    // 移動平均（n は奇数。端は使える範囲だけで平均）
    SP.movingAverage = (arr, n) => {
        if (!n || n <= 1) return Float64Array.from(arr);
        const h = Math.floor(n / 2);
        const out = new Float64Array(arr.length);
        for (let i = 0; i < arr.length; i++) {
            let s = 0, c = 0;
            for (let k = i - h; k <= i + h; k++) {
                if (k >= 0 && k < arr.length && Number.isFinite(arr[k])) { s += arr[k]; c++; }
            }
            out[i] = c ? s / c : NaN;
        }
        return out;
    };

    // 単調増加の xs 上の値 ys を x で線形補間
    SP.interp = (xs, ys, x) => {
        const n = xs.length;
        if (x <= xs[0]) return ys[0];
        if (x >= xs[n - 1]) return ys[n - 1];
        let lo = 0, hi = n - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (xs[mid] <= x) lo = mid; else hi = mid;
        }
        const t = (x - xs[lo]) / (xs[hi] - xs[lo]);
        return ys[lo] + t * (ys[hi] - ys[lo]);
    };

    // 波長 (nm) → 見た目の色（グラフの帯に使う目安）
    SP.wavelengthToRGB = (wl) => {
        let r = 0, g = 0, b = 0;
        if (wl >= 380 && wl < 440) { r = -(wl - 440) / 60; b = 1; }
        else if (wl < 490) { g = (wl - 440) / 50; b = 1; }
        else if (wl < 510) { g = 1; b = -(wl - 510) / 20; }
        else if (wl < 580) { r = (wl - 510) / 70; g = 1; }
        else if (wl < 645) { r = 1; g = -(wl - 645) / 65; }
        else if (wl <= 780) { r = 1; }
        let f = 0;
        if (wl >= 380 && wl < 420) f = 0.3 + 0.7 * (wl - 380) / 40;
        else if (wl >= 420 && wl <= 700) f = 1;
        else if (wl > 700 && wl <= 780) f = 0.3 + 0.7 * (780 - wl) / 80;
        const c = (v) => Math.round(255 * Math.pow(v * f, 0.8));
        return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
    };

    // ブラウザに保存（使えないときは何もしない）
    SP.store = {
        get(key, fallback) {
            try {
                const v = localStorage.getItem(key);
                return v === null ? fallback : JSON.parse(v);
            } catch { return fallback; }
        },
        set(key, value) {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できない環境 */ }
        }
    };

    // 必要になったときだけ外部スクリプトを読む（HEIC 変換など）
    SP.loadScript = (url) => new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = url;
        s.onload = resolve;
        s.onerror = () => reject(new Error('読み込めませんでした: ' + url));
        document.head.appendChild(s);
    });

    // 画面下に短いお知らせを出す
    SP.toast = (msg, kind = 'info') => {
        const el = SP.$('toast');
        el.textContent = msg;
        el.className = `toast show ${kind}`;
        clearTimeout(SP._toastTimer);
        SP._toastTimer = setTimeout(() => { el.className = 'toast'; }, 3500);
    };

    SP.download = (blob, name) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    SP.stamp = () => {
        const d = new Date();
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    };
})(window.SP);
