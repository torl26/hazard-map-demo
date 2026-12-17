import React from 'react';

const LEVEL_LEGEND = [
  { key: 'danger', label: '危険', color: '#b91c1c', desc: '久留米市外: 想定浸水深3m以上の区域内 / 久留米市内: 雨量・警報が強い基準に達している' },
  { key: 'caution', label: '注意', color: '#f97316', desc: '久留米市外: 想定浸水深3m未満の区域内 / 久留米市内: 雨量・警報が弱い基準に達している' },
  { key: 'unknown', label: '判定エリア外', color: '#94a3b8', desc: '久留米市外で想定区域外、または現在地を未取得。久留米市内では雨量・警報が基準に達していない、または取得できていない状態(安全を意味しません)' },
  { key: 'shelter', label: '避難所', color: '#16a34a', desc: '久留米市周辺の指定避難所(大きい緑丸は最寄りの安全な避難所)' },
];

const STEPS = [
  { title: '現在地を取得', desc: 'ブラウザの位置情報をもとに、現在地をリアルタイムに地図上へ表示します。' },
  { title: '危険度を判定', desc: '現在地の雨量・警報(久留米市内)または浸水想定区域(久留米市外)をもとに、「危険・注意・判定エリア外」の3段階で表示します。' },
  { title: '避難所ルートを確認', desc: '危険エリアを避けた、最寄りの安全な避難所までのルートを地図上に表示します。' },
];

export default function HomeScreen({ onStart }) {
  return (
    <div className="home-screen" style={styles.root}>
      <div className="home-screen-scroll" style={styles.scroll}>
      <div className="home-screen-content" style={styles.content}>
        <p style={styles.eyebrow}>水害リアルタイム危険度マップ</p>
        <h1 style={styles.heading}>リアルタイム危険度マップ</h1>
        <p style={styles.lead}>
          現在地の洪水リスクをその場で確認し、安全な避難所までのルートを
          案内するアプリです。
        </p>

        <section style={styles.section}>
          <h2 style={styles.sectionTitle}>使い方</h2>
          <ol style={styles.stepList}>
            {STEPS.map((step, i) => (
              <li key={step.title} style={styles.stepItem}>
                <span style={styles.stepNumber}>{i + 1}</span>
                <div>
                  <p style={styles.stepTitle}>{step.title}</p>
                  <p style={styles.stepDesc}>{step.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section style={styles.section}>
          <h2 style={styles.sectionTitle}>地図上の色分けの意味</h2>
          <ul style={styles.legendList}>
            {LEVEL_LEGEND.map(level => (
              <li key={level.key} style={styles.legendItem}>
                <span style={{ ...styles.legendDot, background: level.color }} />
                <span>
                  <strong style={styles.legendLabel}>{level.label}</strong>
                  <span style={styles.legendDesc}> — {level.desc}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section style={styles.section}>
          <h2 style={styles.sectionTitle}>データ出典・注意事項</h2>
          <p style={styles.note}>
            危険度の判定に使う浸水想定区域は、国土数値情報（国土交通省の公開データ）
            による久留米市周辺の河川（筑後川本流を含む）の洪水浸水想定区域です。
            この区域データは久留米市外での判定にのみ使われます。
          </p>
          <p style={styles.note}>
            危険度バッジの判定方法は、久留米市内と市外で異なります。久留米市内では
            浸水想定区域データは使わず、久留米アメダスの1時間雨量と気象庁の警報
            だけで判定します。久留米市外では、浸水想定区域データの浸水深ランクに
            よる簡易な割り当て（3m以上で危険、3m未満で注意）で判定します。
            いずれも実際の避難判断に使える精度の危険度評価ではありません。
            雨量・警報が基準に達していない、または取得できない場合は「判定エリア外」
            と表示されますが、これは安全を意味するものではありません。
            実際の河川水位とは依然として連携していません。避難の判断は
            自治体等の公式な情報も必ず確認してください。
          </p>
        </section>
      </div>
      </div>

      <div className="home-screen-footer" style={styles.footer}>
        <div style={styles.footerInner}>
          <button className="home-start-btn" style={styles.startBtn} onClick={onStart}>
            地図を開く
          </button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  root: {
    height: '100%', width: '100%',
    background: '#0b0f19', color: '#f8fafc',
    display: 'flex', flexDirection: 'column',
  },
  scroll: {
    flex: '1 1 auto', overflowY: 'auto', display: 'flex', justifyContent: 'center',
    padding: 'max(24px, env(safe-area-inset-top)) 16px 16px',
  },
  footer: {
    flexShrink: 0, display: 'flex', justifyContent: 'center',
    padding: '12px 16px max(16px, env(safe-area-inset-bottom))',
    background: 'linear-gradient(to top, #0b0f19 60%, rgba(11,15,25,0))',
    boxShadow: '0 -8px 16px -8px rgba(0,0,0,0.3)',
  },
  content: { width: '100%', maxWidth: 560 },
  footerInner: { width: '100%', maxWidth: 560 },
  eyebrow: {
    margin: '0 0 6px', fontSize: 12, fontWeight: 700, letterSpacing: '0.08em',
    color: '#60a5fa', textTransform: 'uppercase',
  },
  heading: { margin: '0 0 10px', fontSize: 'clamp(22px, 6vw, 28px)', fontWeight: 800, lineHeight: 1.25 },
  lead: { margin: '0 0 28px', fontSize: 15, lineHeight: 1.7, color: '#cbd5e1' },
  section: { marginBottom: 26 },
  sectionTitle: {
    margin: '0 0 14px', fontSize: 13, fontWeight: 700, color: '#94a3b8',
    letterSpacing: '0.04em', textTransform: 'uppercase',
  },
  stepList: { margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 14 },
  stepItem: { display: 'flex', gap: 12, alignItems: 'flex-start' },
  stepNumber: {
    flexShrink: 0, width: 26, height: 26, borderRadius: '50%',
    background: '#1e293b', color: '#60a5fa', fontWeight: 700, fontSize: 13,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  stepTitle: { margin: '2px 0 4px', fontWeight: 700, fontSize: 15 },
  stepDesc: { margin: 0, fontSize: 13.5, lineHeight: 1.6, color: '#94a3b8' },
  legendList: { margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 10 },
  legendItem: { display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14, lineHeight: 1.5 },
  legendDot: { flexShrink: 0, marginTop: 5, display: 'inline-block', width: 11, height: 11, borderRadius: '50%' },
  legendLabel: { color: '#f8fafc' },
  legendDesc: { color: '#94a3b8' },
  note: { margin: '0 0 10px', fontSize: 13, lineHeight: 1.7, color: '#94a3b8' },
  startBtn: {
    display: 'block', width: '100%', marginTop: 8,
    padding: '14px 20px', fontSize: 16, fontWeight: 700,
    background: '#2563eb', color: '#fff', border: 'none', borderRadius: 12,
    cursor: 'pointer', boxShadow: '0 8px 20px rgba(37,99,235,0.35)',
  },
};
