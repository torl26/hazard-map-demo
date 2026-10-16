import React, { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Circle, Polygon, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { useGeolocation } from './useGeolocation.js';
import { hazardZones } from './hazardZones.js';
import { assessDangerAtPoint } from './dangerAssessment.js';

// Leafletのデフォルトマーカー画像はVite等のバンドラー経由だとパス解決に失敗する
// (既知の問題)。明示的にimportした画像を割り当てて回避する。
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const LEVEL_STYLE = {
  danger: { badge: '危険', color: '#ef4444' },
  caution: { badge: '注意', color: '#f59e0b' },
  unknown: { badge: '判定エリア外', color: '#64748b' },
};

// 現在地取得前の初期表示用(久留米市中心付近)
const DEFAULT_CENTER = [33.3192, 130.5083];
const DEFAULT_ZOOM = 15;

// 初回の位置取得時に一度だけ地図を現在地へ寄せる。以降はユーザーの操作を優先し、
// 自動では動かさない(「現在地に戻る」ボタンで手動再センタリングする)。
function AutoCenterOnce({ position }) {
  const map = useMap();
  const hasCenteredRef = useRef(false);

  useEffect(() => {
    if (position && !hasCenteredRef.current) {
      map.setView([position.lat, position.lng], DEFAULT_ZOOM);
      hasCenteredRef.current = true;
    }
  }, [position, map]);

  return null;
}

function RecenterButton({ position }) {
  const map = useMap();
  if (!position) return null;
  return (
    <button
      style={styles.recenterBtn}
      onClick={() => map.setView([position.lat, position.lng], map.getZoom())}
    >
      現在地に戻る
    </button>
  );
}

export default function HazardMapView() {
  const { position, status, errorMessage, retry } = useGeolocation();

  const danger = position
    ? assessDangerAtPoint(position.lat, position.lng, hazardZones)
    : { level: 'unknown', matchedZone: null };
  const dangerStyle = LEVEL_STYLE[danger.level];

  return (
    <div style={styles.root}>
      <div style={styles.header}>
        <span style={styles.title}>リアルタイム危険度マップ</span>
        <span style={{ ...styles.badge, background: dangerStyle.color }}>
          {dangerStyle.badge}
        </span>
      </div>

      {status === 'error' && (
        <div style={styles.banner}>
          {errorMessage}
          <button onClick={retry} style={styles.retryBtn}>再試行</button>
        </div>
      )}
      {(status === 'idle' || status === 'locating') && (
        <div style={styles.banner}>現在地を取得中...</div>
      )}

      <MapContainer center={DEFAULT_CENTER} zoom={DEFAULT_ZOOM} style={{ flex: 1 }}>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />

        {hazardZones.map(zone => {
          const zoneStyle = LEVEL_STYLE[zone.level];
          const pathOptions = { color: zoneStyle.color, fillOpacity: 0.2 };
          return zone.shape.type === 'circle' ? (
            <Circle
              key={zone.id}
              center={zone.shape.center}
              radius={zone.shape.radiusM}
              pathOptions={pathOptions}
            />
          ) : (
            <Polygon key={zone.id} positions={zone.shape.points} pathOptions={pathOptions} />
          );
        })}

        {position && <Marker position={[position.lat, position.lng]} />}
        <AutoCenterOnce position={position} />
        <RecenterButton position={position} />
      </MapContainer>
    </div>
  );
}

const styles = {
  root: { display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw' },
  header: {
    display: 'flex', alignItems: 'center', gap: 12,
    padding: '12px 20px', background: '#0b0f19', color: '#f8fafc',
  },
  title: { fontWeight: 700, fontSize: 16 },
  badge: { color: '#fff', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 },
  banner: { padding: '8px 20px', background: '#1e293b', color: '#f8fafc', fontSize: 13 },
  recenterBtn: {
    position: 'absolute', bottom: 24, right: 24, zIndex: 1000,
    padding: '8px 14px', background: '#2563eb', color: '#fff',
    border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600,
  },
  retryBtn: {
    marginLeft: 12,
    padding: '4px 12px', background: '#2563eb', color: '#fff',
    border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 13,
  },
};
