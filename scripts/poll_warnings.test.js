import { describe, it, expect } from 'vitest';
import { findLatestDocumentUrl, parseMunicipalityWarnings } from './poll_warnings.js';

const SAMPLE_DOCUMENT = `<?xml version="1.0" encoding="UTF-8"?>
<Report>
<Body>
<Warning>
<Information type="気象警報・注意報（府県予報区等）">
<Item>
<Kind><Name>大雨警報</Name><Code>03</Code></Kind>
<Area><Name>福岡県</Name><Code>400000</Code></Area>
</Item>
</Information>
<Information type="気象警報・注意報（市町村等）">
<Item>
<Kind><Status>発表警報・注意報はなし</Status></Kind>
<Area><Name>大牟田市</Name><Code>4020200</Code></Area>
</Item>
<Item>
<Kind><Name>大雨警報</Name><Code>03</Code></Kind>
<Kind><Name>洪水警報</Name><Code>04</Code></Kind>
<Area><Name>久留米市</Name><Code>4020300</Code></Area>
</Item>
</Information>
</Warning>
</Body>
</Report>`;

describe('parseMunicipalityWarnings', () => {
  it('市町村等セクションの該当エリアのKindから警報種別を判定する', () => {
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '4020300')).toEqual({
      heavyRain: true,
      flood: true,
      landslide: false,
    });
  });

  it('発表警報・注意報はなしの場合は全てfalse', () => {
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '4020200')).toEqual({
      heavyRain: false,
      flood: false,
      landslide: false,
    });
  });

  it('該当エリアコードが無い場合は全てfalse', () => {
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '9999999')).toEqual({
      heavyRain: false,
      flood: false,
      landslide: false,
    });
  });

  it('市町村等以外のセクション(府県予報区等)のKindは拾わない', () => {
    // SAMPLE_DOCUMENTの府県予報区等セクションには400000向けの大雨警報があるが、
    // これは市町村コード4020300とは別物なので混ざらないことを確認する
    expect(parseMunicipalityWarnings(SAMPLE_DOCUMENT, '400000')).toEqual({
      heavyRain: false,
      flood: false,
      landslide: false,
    });
  });

  it('土砂災害警戒情報は「土砂災害警戒情報」表記・「大雨警報(土砂災害)」表記のどちらでもlandslideになる', () => {
    const doc = SAMPLE_DOCUMENT.replace(
      '<Kind><Name>洪水警報</Name><Code>04</Code></Kind>',
      '<Kind><Name>洪水警報</Name><Code>04</Code></Kind><Kind><Name>大雨警報(土砂災害)</Name><Code>03</Code></Kind>'
    );
    expect(parseMunicipalityWarnings(doc, '4020300').landslide).toBe(true);
  });
});

describe('findLatestDocumentUrl', () => {
  const FEED = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<entry>
<id>https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_400000.xml</id>
<link type="application/xml" href="https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_400000.xml"/>
</entry>
<entry>
<id>https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_471000.xml</id>
<link type="application/xml" href="https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_471000.xml"/>
</entry>
</feed>`;

  it('指定した官署コードのVPWW53電文のURLを返す', () => {
    expect(findLatestDocumentUrl(FEED, '400000')).toBe(
      'https://www.data.jma.go.jp/developer/xml/data/20261210011006_0_VPWW53_400000.xml'
    );
  });

  it('見つからない場合はnullを返す', () => {
    expect(findLatestDocumentUrl(FEED, '999999')).toBeNull();
  });
});
