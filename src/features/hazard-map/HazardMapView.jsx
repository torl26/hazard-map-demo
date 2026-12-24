import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Circle, CircleMarker, Polygon, Polyline, Popup, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useGeolocation } from './useGeolocation.js';
import HomeScreen from './HomeScreen.jsx';
import { hazardZones } from './hazardZones.js';
import { assessDangerAtPoint } from './dangerAssessment.js';
import { buildSafeRoutingGraph, findSafeRoute } from './routing.js';
import { zoneBbox, buildZoneGridIndex, queryZoneGridIndex, overrideZoneLevelsOverlappingBounds, excludeZonesOverlappingBounds } from './zoneBbox.js';
import { groupZonesForRendering } from './zoneRenderGroups.js';
import { useWarnings } from './useWarnings.js';
import { KURUME_AREA_CODE, KURUME_BBOX, getAreaWarningState, escalateLevelForWarnings, isWithinKurumeBbox } from './warningEscalation.js';
import { useRainfall } from './useRainfall.js';
import { parseTestOverrides, TEST_SCENARIOS, DEV_TEST_POSITION, withTestPosition } from './testScenario.js';

const LEVEL_STYLE = {
  danger: { badge: '危険', color: '#b91c1c' },
  caution: { badge: '注意', color: '#f97316' },
  unknown: { badge: '判定エリア外', color: '#94a3b8' },
};

// ゾーンのpathOptionsはレベルごとに固定なので、モジュールスコープで一度だけ生成する。
// (コンポーネント内でオブジェクトリテラルを毎回作ると、参照が変わるたびにreact-leafletが
// 描画中の全ポリゴンのsetStyleを呼び直してしまうため。表示範囲で絞り込んだ後でも
// GPS位置の更新のたびにこれが無駄に走ると体感できるほど重くなりうる)
const ZONE_PATH_OPTIONS = {
  danger: { color: LEVEL_STYLE.danger.color, fillOpacity: 0.2 },
  caution: { color: LEVEL_STYLE.caution.color, fillOpacity: 0.2 },
  unknown: { color: LEVEL_STYLE.unknown.color, fillOpacity: 0.2 },
};

// 現在地マーカー。従来のピン型アイコン(Marker)は地図上の他の要素(危険エリアの
// ポリゴン等があった頃)に埋もれて見えづらかったため、視認性の高い青い丸(Googleマップ等の
// 現在地表示に近い見た目)に変更。外側のうすい円(ハロー)+内側の塗りつぶした丸の
// 2つを重ねて表示する。
const CURRENT_POSITION_HALO_OPTIONS = {
  color: '#2563eb', weight: 0, fillColor: '#2563eb', fillOpacity: 0.2,
};
const CURRENT_POSITION_DOT_OPTIONS = {
  color: '#ffffff', weight: 3, fillColor: '#2563eb', fillOpacity: 1,
};

// 避難所マーカー。日本の避難場所標識の配色(緑)に合わせた丸で表示する。
// 現在地から最寄りの安全な避難所(displayedRoute.shelter)には、現在地マーカーと
// 同様にハロー(外側のうすい円)を重ねて目立たせる。
const SHELTER_DOT_OPTIONS = {
  color: '#ffffff', weight: 2, fillColor: '#16a34a', fillOpacity: 1,
};
const SHELTER_HALO_OPTIONS = {
  color: '#16a34a', weight: 0, fillColor: '#16a34a', fillOpacity: 0.25,
};

// 現在地取得前の初期表示用(久留米市中心付近)
const DEFAULT_CENTER = [33.3192, 130.5083];
const DEFAULT_ZOOM = 15;

// これより縮小(ズームアウト)できないようにする下限。久留米市外の危険エリアは
// 実データで約14.7万件あり、広い範囲を表示するズームレベルほど一度に描画する
// ゾーン数が増えて重くなる(ZoneOverlaysの表示範囲フィルタは効くが、フィルタ後の
// 件数自体が増える)ため、DEFAULT_ZOOM(初期表示)からズームアウトできないようにする。
const MIN_ZOOM = DEFAULT_ZOOM;

// 避難所ルートの再計算をスキップする移動量のしきい値(メートル)。GPS位置はごく
// 小刻みにも更新されるため、そのたびにダイクストラ法(道路グラフ全体、約87,648エッジ)を
// 回すのは無駄が大きい。前回ルートを計算した地点からこの距離未満しか動いていなければ、
// 既存のルートをそのまま使い回す。(危険エリアによる通行可否の判定という重い前処理は
// buildSafeRoutingGraphでデータ取得時に1回だけ行い、ここでの再計算には含まれない。)
const ROUTE_RECOMPUTE_THRESHOLD_M = 20;

// 表示範囲の先読み(事前描画)用の余白の倍率。表示範囲の各辺に対して、この倍率分だけ
// 外側まであらかじめゾーンを描画しておく(例: 1.0なら表示範囲の上下左右それぞれに
// 表示範囲と同じ幅/高さの余白を持たせる=合計で縦横とも3倍、面積では約9倍の範囲を
// 描画対象にする)。MIN_ZOOMで1画面あたりの描画範囲自体に上限を設けているぶん、
// 余白を大きめに取ってもパン時の見た目の破綻(ポップイン)を抑えやすい。
const PAN_PRELOAD_PADDING_FACTOR = 1.0;

// routing.jsのhaversineDistanceMと同じ式。DOM非依存の純粋関数のみを使う方針
// (このファイル内で完結させるため、既存の慣習どおりファイルごとに複製する)。
function haversineDistanceM(lat1, lng1, lat2, lng2) {
  const toRad = deg => (deg * Math.PI) / 180;
  const earthRadiusM = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusM * Math.asin(Math.sqrt(a));
}

// 避難所ルートを再計算すべきかどうかを判定する純粋関数。
// - まだ一度も計算していない(lastPositionがない)、または
// - 前処理済みの経路探索グラフ・避難所のいずれかが(参照として)変わった、または
// - 前回計算した地点からROUTE_RECOMPUTE_THRESHOLD_M以上動いた
// 場合にtrueを返す。それ以外(位置がわずかに動いただけ)はfalseを返し、
// 直前のルートをそのまま使い回せるようにする。
function shouldRecomputeRoute(last, next) {
  if (!last.position) return true;
  if (last.safeGraph !== next.safeGraph || last.shelters !== next.shelters) {
    return true;
  }
  return (
    haversineDistanceM(last.position.lat, last.position.lng, next.position.lat, next.position.lng) >=
    ROUTE_RECOMPUTE_THRESHOLD_M
  );
}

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
      className="recenter-btn"
      style={styles.recenterBtn}
      onClick={() => map.setView([position.lat, position.lng], map.getZoom())}
    >
      現在地に戻る
    </button>
  );
}

// 開発用テスト位置(?lat=..&lng=..)が有効なときだけ、地図クリックでテスト位置を
// クリックした地点へ移動できるようにする(本番ビルドでは呼び出し側がレンダリングしない)。
// クリックのたびにクエリ文字列を書き換えて再読み込みする(他のシナリオ切替ボタンと
// 同じ仕組みに揃えるため、SPA的な状態更新ではなくURL遷移で統一している)。
function TestPositionClickHandler() {
  useMapEvents({
    click(e) {
      window.location.search = withTestPosition(window.location.search, {
        lat: e.latlng.lat,
        lng: e.latlng.lng,
      });
    },
  });
  return null;
}

function leafletBoundsToBbox(bounds) {
  return {
    minLat: bounds.getSouth(),
    maxLat: bounds.getNorth(),
    minLng: bounds.getWest(),
    maxLng: bounds.getEast(),
  };
}

// 地図の表示範囲に重なる危険エリアだけを描画する(久留米市内外問わず全件が対象)。
// 約14.7万件のゾーンを常に全部Leafletのレイヤーとしてマウントすると、初期表示だけで
// 数十秒かかりブラウザが応答不能になるため、表示範囲外のzoneはそもそも描画対象に
// しない。パン・ズームのたびに'moveend'/'zoomend'で表示範囲を取り直し、絞り込みを
// やり直す(危険度判定・経路探索は引き続き全件のallZonesを使うので、この絞り込みは
// 描画だけに影響する)。絞り込み自体もzoneGridIndex(格子状の空間インデックス)を使い、
// パン・ズームのたびに全件を線形スキャンし直すことを避けている
// (インデックスの構築はallZonesが変わったときに1回だけ行う。buildZoneGridIndex参照)。
//
// 久留米市内のzoneだけは、表示直前にlevelを固定の浸水想定深ランクから
// kurumeRainLevel(今の雨量・警報から判定した危険度)へ上書きする。久留米市内の
// 危険度バッジ自体がこの値で決まっているため、地図の塗り色もこれに連動させることで
// 「塗りとバッジが矛盾する」という以前の問題を避けつつ、大雨時にはその場で赤く
// 変わるようにしている。上書きは表示範囲内(zoneGridIndexから絞り込んだ後)の
// zoneだけに行うため、全件(約14.7万件)を毎回舐め直すことはない。
function ZoneOverlays({ zoneGridIndex, kurumeRainLevel }) {
  const map = useMap();
  const [bounds, setBounds] = useState(() => leafletBoundsToBbox(map.getBounds()));

  // handlersオブジェクトの参照をmapが変わらない限り安定させる(useMapEventsは
  // handlersが変わるたびにmap.off→map.onをやり直すため、毎レンダリングで新しい
  // オブジェクトを渡すとパン・ズームのたびに無駄な再購読が発生してしまう)。
  const handlers = useMemo(() => {
    const updateBounds = () => setBounds(leafletBoundsToBbox(map.getBounds()));
    return { moveend: updateBounds, zoomend: updateBounds };
  }, [map]);
  useMapEvents(handlers);

  // 表示範囲の外側も先読みして描画しておくことで、パンしたときに「見えていなかった
  // ゾーンが一瞬遅れて現れる」というポップインを感じにくくする。MIN_ZOOMで一度に
  // 描画するゾーン数の上限は抑えているので、ここは少し余裕を持たせた値にしている。
  const paddedBounds = useMemo(() => {
    const latPad = (bounds.maxLat - bounds.minLat) * PAN_PRELOAD_PADDING_FACTOR;
    const lngPad = (bounds.maxLng - bounds.minLng) * PAN_PRELOAD_PADDING_FACTOR;
    return {
      minLat: bounds.minLat - latPad,
      maxLat: bounds.maxLat + latPad,
      minLng: bounds.minLng - lngPad,
      maxLng: bounds.maxLng + lngPad,
    };
  }, [bounds]);

  const visibleZones = useMemo(() => {
    const zones = queryZoneGridIndex(zoneGridIndex, paddedBounds);
    return overrideZoneLevelsOverlappingBounds(zones, KURUME_BBOX, kurumeRainLevel);
  }, [zoneGridIndex, paddedBounds, kurumeRainLevel]);

  // 表示範囲内のzoneをLeafletに渡す前に、危険度レベルごとの1つのマルチポリゴンへ
  // まとめる(groupZonesForRendering参照)。zoneひとつずつに個別のPolygonレイヤーを
  // 作ると、表示範囲内のzone数が多い場所でパン・ズームのたびにそれだけの数のレイヤー
  // 構築が発生して重くなるため。
  const { polygonPositionsByLevel, circles } = useMemo(
    () => groupZonesForRendering(visibleZones),
    [visibleZones]
  );

  return [
    ...Object.entries(polygonPositionsByLevel).map(([level, positions]) => (
      <Polygon key={`level-${level}`} positions={positions} pathOptions={ZONE_PATH_OPTIONS[level]} />
    )),
    ...circles.map(zone => (
      <Circle
        key={zone.id}
        center={zone.shape.center}
        radius={zone.shape.radiusM}
        pathOptions={ZONE_PATH_OPTIONS[zone.level]}
      />
    )),
  ];
}

export default function HazardMapView() {
  // 開発用テストオーバーライド(シナリオ切替・テスト位置クリック)はURLを書き換えて
  // ページ全体を再読み込みする方式のため、そのたびにホーム画面に戻ってしまうと
  // 確認作業が「地図を開く」のクリックだらけになってしまう。URLに何らかの
  // オーバーライドが付いている(=既に地図画面で確認作業中だった)場合は、
  // ホーム画面を飛ばして直接地図画面を開く。
  const [showHome, setShowHome] = useState(() => {
    if (!import.meta.env.DEV) return true;
    return Object.keys(parseTestOverrides(window.location.search)).length === 0;
  });
  const { position: geoPosition, status, errorMessage, retry } = useGeolocation();
  const { warnings } = useWarnings();
  const [showInfo, setShowInfo] = useState(false);
  const [showScenarios, setShowScenarios] = useState(false);
  const [floodZones, setFloodZones] = useState([]);
  const [floodZonesStatus, setFloodZonesStatus] = useState('loading'); // 'loading' | 'done' | 'error'

  useEffect(() => {
    fetch('/floodZones.json')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        setFloodZones(data);
        setFloodZonesStatus('done');
      })
      .catch(() => setFloodZonesStatus('error'));
  }, []);

  const [roadGraph, setRoadGraph] = useState({ nodes: [], edges: [] });
  const [roadGraphStatus, setRoadGraphStatus] = useState('loading'); // 'loading' | 'done' | 'error'

  useEffect(() => {
    fetch('/roadGraph.json')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        setRoadGraph(data);
        setRoadGraphStatus('done');
      })
      .catch(() => setRoadGraphStatus('error'));
  }, []);

  const [shelters, setShelters] = useState([]);
  const [sheltersStatus, setSheltersStatus] = useState('loading'); // 'loading' | 'done' | 'error'

  useEffect(() => {
    fetch('/shelters.json')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        setShelters(data);
        setSheltersStatus('done');
      })
      .catch(() => setSheltersStatus('error'));
  }, []);

  const allZones = useMemo(() => [...hazardZones, ...floodZones], [floodZones]);

  // 地図上には浸水想定区域を久留米市内外問わず全件塗る。ただし久留米市内のzoneは
  // ZoneOverlays内でlevelをkurumeRainLevel(今の雨量・警報から判定した危険度)に
  // 上書きしてから描画するため、実際に塗られる色は固定の浸水想定深ランクではなく
  // 今の雨量・警報に連動する(大雨になれば赤くなる)。
  const zoneGridIndex = useMemo(() => {
    return buildZoneGridIndex(allZones.map(zone => ({ zone, bbox: zoneBbox(zone) })));
  }, [allZones]);

  // 開発時に、実際の雨を待たずに「大雨が降っている」状況をURLクエリパラメータで
  // 再現してテストできるようにする(例: ?rain=60&flood=1)。本番ビルドでは
  // import.meta.env.DEVがfalseになるため無効(ユーザーがURLで危険度を偽装できないようにする)。
  const testOverrides = import.meta.env.DEV ? parseTestOverrides(window.location.search) : {};
  const activeScenarioId = TEST_SCENARIOS.find(
    s => JSON.stringify(s.overrides) === JSON.stringify(testOverrides)
  )?.id;
  // 位置情報の許可なしでもバッジ・避難所ルートの挙動を確認できるようにする、
  // 開発用のテスト位置上書き(?lat=..&lng=..)。実際のGPS取得値より優先する。
  const position = testOverrides.position ?? geoPosition;
  const { rainfall1hMm: fetchedRainfall1hMm } = useRainfall();
  const rainfall1hMm = testOverrides.rain !== undefined ? testOverrides.rain : fetchedRainfall1hMm;
  const warningState = {
    ...getAreaWarningState(warnings, KURUME_AREA_CODE),
    ...(testOverrides.heavyRain !== undefined ? { heavyRain: testOverrides.heavyRain } : {}),
    ...(testOverrides.flood !== undefined ? { flood: testOverrides.flood } : {}),
    ...(testOverrides.landslide !== undefined ? { landslide: testOverrides.landslide } : {}),
  };
  // 久留米市内全体に対して単一のアメダス観測点・警報エリアの値を使っているため、
  // 現在地の有無・正確な位置に関わらず算出できる(位置情報がなくても地図の塗り色を
  // 更新できるようにするため、position依存のdangerLevelとは別に切り出している)。
  const kurumeRainLevel = escalateLevelForWarnings('unknown', warningState, rainfall1hMm ?? 0);
  let dangerLevel = 'unknown';
  if (position) {
    dangerLevel = isWithinKurumeBbox(position.lat, position.lng)
      // 久留米市内: 浸水区域データは使わず、雨量・警報だけで判定する
      ? kurumeRainLevel
      // 久留米市外: 従来通り浸水区域データだけで判定する
      : assessDangerAtPoint(position.lat, position.lng, allZones).level;
  }
  const danger = { level: dangerLevel };
  const dangerStyle = LEVEL_STYLE[danger.level];

  // 避難所ルートの通行可否判定に使うゾーンも、久留米市内については塗り色と同じ基準
  // (kurumeRainLevel)に連動させる。「危険」のときだけ久留米市内の浸水想定区域を
  // 通行不可にし、「注意」「判定エリア外」のときは久留米市内を通行可にする(従来通り
  // 常時通行不可だと、雨が降っていないのにバッジが安全寄りでも遠回りを強いられて
  // 矛盾するため)。久留米市外のゾーンは雨量データが無いため、従来通り常に通行不可のまま。
  const routingZones = useMemo(() => {
    return kurumeRainLevel === 'danger' ? allZones : excludeZonesOverlappingBounds(allZones, KURUME_BBOX);
  }, [allZones, kurumeRainLevel]);

  // 危険エリアで塞がれた道路区間を除いた経路探索用グラフ。危険エリアの空間インデックス
  // 構築・全ノード/全区間の通行可否判定という重い前処理(実データで約1.4秒)なので、
  // 道路グラフ・routingZonesが変わったときだけ作り直す(GPS位置の更新では作り直さない。
  // routingZonesはkurumeRainLevelが「危険」をまたいで変化したときだけ変わるので、
  // 雨量ポーリングのたびに毎回作り直すわけではない)。
  // 実際の浸水想定区域データ(floodZones.json)の取得が完了するまでは作らない。
  // 読込中・読込失敗のときにテストデータだけで照合したルートを「安全なルート」として
  // 表示してしまわないようにするため。
  const safeGraph = useMemo(() => {
    if (floodZonesStatus !== 'done' || roadGraph.nodes.length === 0) return null;
    return buildSafeRoutingGraph(roadGraph, routingZones);
  }, [roadGraph, routingZones, floodZonesStatus]);

  // 避難所ルートはuseStateで保持し、GPS位置が更新されるたびに無条件で
  // ダイクストラ法(道路グラフ全体、約87,648エッジ)を再実行することは避ける。
  // shouldRecomputeRoute()が「十分動いた」「データが変わった」と判定したときのみ
  // 再計算し、それ以外は直前のルートをそのまま表示し続ける。
  const [safeRoute, setSafeRoute] = useState(null);
  const lastRouteInputsRef = useRef({ position: null, safeGraph: null, shelters: null });

  useEffect(() => {
    if (!position || !safeGraph || shelters.length === 0) {
      lastRouteInputsRef.current = { position: null, safeGraph, shelters };
      setSafeRoute(null);
      return;
    }

    const nextInputs = { position, safeGraph, shelters };
    if (!shouldRecomputeRoute(lastRouteInputsRef.current, nextInputs)) {
      return;
    }

    lastRouteInputsRef.current = nextInputs;
    setSafeRoute(findSafeRoute(safeGraph, position.lat, position.lng, shelters));
  }, [position, safeGraph, shelters]);

  // 描画時にも浸水データ照合済みのグラフがあることを確認する(上のeffectがstateを
  // 消すまでの1フレームでも、照合されていない古いルートを描かないため)。
  const displayedRoute = safeGraph ? safeRoute : null;

  if (showHome) {
    return (
      <div className="app-root" style={styles.root}>
        <HomeScreen onStart={() => setShowHome(false)} />
      </div>
    );
  }

  return (
    <div className="app-root" style={styles.root}>
      <div className="app-header" style={styles.header}>
        <span className="app-title" style={styles.title}>リアルタイム危険度マップ</span>
        <span className="danger-badge" style={{ ...styles.badge, background: dangerStyle.color }}>
          {dangerStyle.badge}
        </span>
        {import.meta.env.DEV && (
          <button
            className="scenario-btn"
            style={styles.infoBtn}
            onClick={() => setShowScenarios(v => !v)}
            aria-label="開発用テストシナリオ"
          >
            🧪
          </button>
        )}
        <button
          className="info-btn"
          style={styles.infoBtn}
          onClick={() => setShowInfo(v => !v)}
          aria-label="このアプリについて"
        >
          ⓘ
        </button>
      </div>

      {import.meta.env.DEV && showScenarios && (
        <div className="scenario-panel" style={styles.infoPanel}>
          <div style={styles.infoHeader}>
            <p style={styles.infoTitle}>テストシナリオ(開発用)</p>
            <button
              className="scenario-close-x"
              style={styles.infoCloseX}
              onClick={() => setShowScenarios(false)}
              aria-label="閉じる"
            >
              ×
            </button>
          </div>
          <p style={styles.infoText}>
            実際の雨を待たずに、雨量・警報の状況を切り替えて危険度バッジや
            避難所ルートの挙動を確認できます(本番ビルドには含まれません)。
          </p>
          <div style={styles.scenarioList}>
            {TEST_SCENARIOS.map(scenario => (
              <button
                key={scenario.id}
                style={{
                  ...styles.scenarioItemBtn,
                  ...(activeScenarioId === scenario.id ? styles.scenarioItemBtnActive : {}),
                }}
                onClick={() => {
                  // シナリオ切替時も、既にテスト位置(lat/lng)を使っていればそれを保持する
                  // (シナリオを変えるたびに位置の上書きが消えると確認作業がやり直しになるため)。
                  const params = new URLSearchParams(scenario.toQueryString());
                  if (testOverrides.position) {
                    params.set('lat', String(testOverrides.position.lat));
                    params.set('lng', String(testOverrides.position.lng));
                  }
                  window.location.search = `?${params.toString()}`;
                }}
              >
                {scenario.label}
              </button>
            ))}
          </div>
          <p style={styles.infoText}>
            位置情報の許可なしでもバッジ・避難所ルートを確認できるよう、
            現在地を久留米市内の固定座標に切り替えられます。
          </p>
          <button
            style={{
              ...styles.scenarioItemBtn,
              ...(testOverrides.position ? styles.scenarioItemBtnActive : {}),
            }}
            onClick={() => {
              window.location.search = testOverrides.position
                ? (() => {
                    const params = new URLSearchParams(window.location.search);
                    params.delete('lat');
                    params.delete('lng');
                    return `?${params.toString()}`;
                  })()
                : withTestPosition(window.location.search, DEV_TEST_POSITION);
            }}
          >
            {testOverrides.position ? 'テスト位置を解除' : 'テスト位置(久留米市内)を使う'}
          </button>
        </div>
      )}

      {showInfo && (
        <div className="info-panel" style={styles.infoPanel}>
          <div style={styles.infoHeader}>
            <p style={styles.infoTitle}>このアプリについて</p>
            <button
              className="info-close-x"
              style={styles.infoCloseX}
              onClick={() => setShowInfo(false)}
              aria-label="閉じる"
            >
              ×
            </button>
          </div>
          <p style={styles.infoText}>
            ブラウザの位置情報から現在地を取得し、今いる場所の危険度を
            リアルタイムに表示します。危険度バッジの判定方法は、久留米市内と
            市外とで異なります。
          </p>
          <p style={styles.infoText}>
            危険度バッジの意味:
          </p>
          <ul style={styles.infoList}>
            <li><span style={{ ...styles.infoDot, background: LEVEL_STYLE.danger.color }} />危険 — 久留米市外: 想定浸水深3m以上の区域内 / 久留米市内: 雨量・警報が強い基準に達している</li>
            <li><span style={{ ...styles.infoDot, background: LEVEL_STYLE.caution.color }} />注意 — 久留米市外: 想定浸水深3m未満の区域内 / 久留米市内: 雨量・警報が弱い基準に達している</li>
            <li><span style={{ ...styles.infoDot, background: LEVEL_STYLE.unknown.color }} />判定エリア外 — 久留米市外で想定区域外、または現在地を未取得。久留米市内では雨量・警報が基準に達していない、または取得できていない状態(安全を意味しません)</li>
            <li><span style={{ ...styles.infoDot, background: SHELTER_DOT_OPTIONS.fillColor }} />避難所 — 久留米市周辺の指定避難所(緑丸がやや大きいものは現在地から最寄りの安全な避難所)</li>
          </ul>
          <p style={styles.infoNote}>
            ※ 久留米市内にいるときは、危険度バッジは浸水想定区域データを
            使わず、実測の雨量と気象庁の警報だけで決まります。
            {rainfall1hMm != null
              ? `久留米アメダスの現在の1時間雨量: ${rainfall1hMm}mm。`
              : '久留米アメダスの雨量情報: 取得できませんでした。'}
            1時間雨量が20mm以上、または大雨警報が発表中で「注意」、
            1時間雨量が50mm以上、または洪水警報・土砂災害警戒情報が発表中で
            「危険」になります。雨量・警報の情報が取得できない、または弱い・
            出ていないことは「安全」を意味するわけではなく、その場合バッジは
            「判定エリア外」のままです。一方、久留米市外にいるときは、
            国土数値情報（国土交通省の公開データ）による久留米市周辺の河川
            （筑後川本流を含む）の洪水浸水想定区域データを使い、想定浸水深
            ランクによる簡易な割り当て（3m以上で危険、3m未満で注意）で
            判定します。こちらも実際の避難判断に使える精度の危険度評価では
            ありません。どちらの場合も、実際の河川水位とは連携していません。
            この浸水想定区域は、久留米市内外問わず地図上に薄い色（赤・オレンジ）で
            表示します。久留米市内では、区域の色はバッジと同じ基準（今の雨量・
            警報）に連動しており、大雨になるにつれて赤く変わります。久留米市外では、
            想定浸水深ランクによる固定の色分けです。避難所ルートも久留米市内では
            これと同じ基準に連動しており、今の雨量・警報が「危険」の基準に達している
            間だけ、久留米市内の浸水想定区域を通行不可として迂回します（「注意」
            「判定エリア外」のときは久留米市内は通行可）。久留米市外は従来通り、
            浸水想定区域を常に通行不可として扱います。
          </p>
          <button className="info-close-btn" style={styles.infoCloseBtn} onClick={() => setShowInfo(false)}>閉じる</button>
        </div>
      )}

      <div className="status-stack" style={styles.statusStack}>
        {status === 'error' && (
          <div className="banner" style={styles.banner}>
            <span>{errorMessage}</span>
            <button onClick={retry} className="retry-btn" style={styles.retryBtn}>再試行</button>
          </div>
        )}
        {(status === 'idle' || status === 'locating') && (
          <div className="banner" style={styles.banner}>現在地を取得中...</div>
        )}
        {floodZonesStatus === 'error' && (
          <div className="banner" style={styles.banner}>実際の浸水想定区域データの読込に失敗しました（テストデータのみ表示中）。道路の浸水を確認できないため、避難所ルート機能は利用できません</div>
        )}
        {(roadGraphStatus === 'error' || sheltersStatus === 'error') && (
          <div className="banner" style={styles.banner}>避難所ルート機能の読込に失敗しました</div>
        )}
        {floodZonesStatus === 'done' && roadGraphStatus === 'done' && sheltersStatus === 'done' && position && displayedRoute && !displayedRoute.shelter && (
          <div className="banner" style={styles.banner}>安全に到達できる避難所が見つかりませんでした</div>
        )}
        {import.meta.env.DEV && testOverrides.position && (
          <div className="banner" style={styles.banner}>テスト位置を使用中です。地図をクリックすると、その地点に移動します</div>
        )}
      </div>

      <MapContainer center={DEFAULT_CENTER} zoom={DEFAULT_ZOOM} minZoom={MIN_ZOOM} style={{ flex: 1 }} preferCanvas>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors / 出典：国土数値情報（洪水浸水想定区域データ）（国土交通省）'
        />

        <ZoneOverlays zoneGridIndex={zoneGridIndex} kurumeRainLevel={kurumeRainLevel} />
        {position && (
          <>
            <CircleMarker
              center={[position.lat, position.lng]}
              radius={14}
              pathOptions={CURRENT_POSITION_HALO_OPTIONS}
            />
            <CircleMarker
              center={[position.lat, position.lng]}
              radius={8}
              pathOptions={CURRENT_POSITION_DOT_OPTIONS}
            />
          </>
        )}
        {shelters.map(shelter => {
          const isNearest = displayedRoute?.shelter?.id === shelter.id;
          return (
            <React.Fragment key={shelter.id}>
              {isNearest && (
                <CircleMarker
                  center={[shelter.lat, shelter.lng]}
                  radius={14}
                  pathOptions={SHELTER_HALO_OPTIONS}
                />
              )}
              <CircleMarker
                center={[shelter.lat, shelter.lng]}
                radius={isNearest ? 9 : 6}
                pathOptions={SHELTER_DOT_OPTIONS}
              >
                <Popup>{shelter.name}{isNearest ? '(現在地から最寄りの安全な避難所)' : ''}</Popup>
              </CircleMarker>
            </React.Fragment>
          );
        })}
        {displayedRoute?.route && (
          <Polyline positions={displayedRoute.route.map(p => [p.lat, p.lng])} />
        )}
        <AutoCenterOnce position={position} />
        <RecenterButton position={position} />
        {import.meta.env.DEV && testOverrides.position && <TestPositionClickHandler />}
      </MapContainer>
    </div>
  );
}

const styles = {
  root: { display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', position: 'relative' },
  header: {
    display: 'flex', alignItems: 'center', gap: 'clamp(8px, 2vw, 12px)',
    padding: 'max(10px, env(safe-area-inset-top)) clamp(12px, 4vw, 20px) 10px',
    background: '#0b0f19', color: '#f8fafc',
  },
  title: {
    fontWeight: 700, fontSize: 'clamp(14px, 4vw, 16px)', minWidth: 0, flex: '1 1 auto',
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  },
  badge: {
    color: '#fff', padding: '4px 11px', borderRadius: 999, fontSize: 'clamp(11px, 3vw, 12px)', fontWeight: 700,
    whiteSpace: 'nowrap', flexShrink: 0, letterSpacing: '0.02em',
  },
  infoBtn: {
    marginLeft: 'auto', flexShrink: 0, width: 30, height: 30,
    background: 'rgba(148,163,184,0.12)', color: '#cbd5e1',
    border: '1px solid #475569', borderRadius: '50%',
    cursor: 'pointer', fontSize: 14, lineHeight: 1,
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
  },
  infoPanel: {
    position: 'absolute', top: 'calc(env(safe-area-inset-top) + 56px)', right: 12, left: 12, zIndex: 1000,
    width: 'auto', maxWidth: 360, marginLeft: 'auto',
    padding: '16px 18px', borderRadius: 14,
    background: '#0f172a', color: '#e2e8f0',
    boxShadow: '0 12px 32px rgba(0,0,0,0.45)', fontSize: 14, lineHeight: 1.65,
  },
  infoHeader: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  infoTitle: { margin: '0 0 10px', fontWeight: 700, fontSize: 15, color: '#f8fafc' },
  infoText: { margin: '0 0 8px', color: '#cbd5e1' },
  infoList: { margin: '0 0 8px', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 },
  infoDot: { display: 'inline-block', width: 9, height: 9, borderRadius: '50%', marginRight: 8 },
  infoNote: { margin: '8px 0 12px', color: '#94a3b8', fontSize: 12 },
  infoCloseX: {
    flexShrink: 0, width: 28, height: 28, marginTop: -2,
    background: 'transparent', color: '#94a3b8', border: 'none',
    borderRadius: '50%', cursor: 'pointer', fontSize: 20, lineHeight: 1,
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
  },
  infoCloseBtn: {
    width: '100%', padding: '10px 14px', background: '#334155', color: '#fff',
    border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: 14,
  },
  scenarioList: { display: 'flex', flexDirection: 'column', gap: 8 },
  scenarioItemBtn: {
    width: '100%', padding: '10px 14px', background: '#1e293b', color: '#e2e8f0',
    border: '1px solid #334155', borderRadius: 8, cursor: 'pointer', fontWeight: 600,
    fontSize: 13, textAlign: 'left',
  },
  scenarioItemBtnActive: {
    background: '#2563eb', borderColor: '#2563eb', color: '#fff',
  },
  statusStack: { display: 'flex', flexDirection: 'column' },
  banner: {
    display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8,
    padding: '10px clamp(12px, 4vw, 20px)', background: '#1e293b', color: '#f8fafc', fontSize: 13,
  },
  recenterBtn: {
    position: 'absolute',
    bottom: 'max(20px, calc(env(safe-area-inset-bottom) + 12px))', right: 20, zIndex: 1000,
    minHeight: 44, padding: '10px 16px', background: '#2563eb', color: '#fff',
    border: 'none', borderRadius: 10, cursor: 'pointer', fontWeight: 600, fontSize: 14,
    boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
  },
  retryBtn: {
    padding: '5px 12px', background: '#2563eb', color: '#fff',
    border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: 13,
  },
};
