import React from 'react';
import ReactDOM from 'react-dom/client';
import HazardMapView from './features/hazard-map/HazardMapView.jsx';

const style = document.createElement('style');
style.textContent = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { overflow: hidden; }
  /* モバイルブラウザ(iOS Safari/Chrome)はアドレスバーの表示状態によって100vhの
     基準が変わり、アプリの一部が画面外に隠れることがある。100dvhに対応した
     ブラウザではそちらを優先する(非対応ブラウザは無効な宣言として無視し、
     上の100vhのままになる)。 */
  .app-root { height: 100dvh; }
  /* 情報パネルは高さの上限を設けず内容量に任せていたため、画面の低い端末
     (画面が小さい、または横向き)では「閉じる」ボタンごと画面外にはみ出し、
     bodyのoverflow:hiddenと相まって閉じる手段がなくなっていた。パネル自身を
     スクロール可能にして、どんな画面サイズでも閉じるボタンに到達できるようにする。 */
  .info-panel { max-height: calc(100vh - 72px); max-height: calc(100dvh - 72px); overflow-y: auto; }
`;
document.head.appendChild(style);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HazardMapView />
  </React.StrictMode>
);
