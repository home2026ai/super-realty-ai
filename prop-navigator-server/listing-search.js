// 找房：解析條件、抓大家房屋全部頁面、篩選
const ROADS = {
    A7: ['文化一路','文桃路','華亞三路','樂善一路','樂善二路','樂善三路','樂善街','樂學路','樂學一路','樂學二路','樂學三路','文青路','文青二路','牛角坡路','文禾路','文學路','文達路','文吉路','文工一路','樂捷段','善捷段','長慶一街','長慶二街','長慶三街'],
    A8: ['文化二路','文化三路','文化七路','文化五路','文化東路','復興一路','復興二路','復興三路','復興北路','復興南路','興華一街','興華三街','文興路','公園路','文昌一街','文昌五街','文東五街','文二三街','文三一街','文三二街','文三三街','文七二街','文七九街','文德二路','忠義路二段','文安街','文南路']
};
const CITIES = { taoyuan: { county: '5', zip: '333' }, newtaipei: { county: '4', zip: '244' } };
const TYPES = [[/透天|別墅/, 'q7', '4'], [/大樓/, 'q7', '3'], [/華廈/, 'q7', '1'], [/公寓/, 'q7', '2'], [/套房/, 'q6', '9'], [/店面/, 'q6', '2'], [/辦公/, 'q6', '3'], [/廠房/, 'q6', '4'], [/土地|農地/, 'q6', '7']];
const CN = { '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };

function refineCriteria(text, criteria) {
    // 社區名稱不拿來判斷條件
    const s = String(text || '').replace(/__\w+?__(=\S+)?/g, ' ')
        .replace(/[０-９Ａ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
        .replace(/(\d)[,，](?=\d{3})/g, '$1');
    const c = { ...criteria };
    const last = (re) => [...s.matchAll(re)].pop();

    const both = /林口/.test(s) && /龜山|A[78]/i.test(s);
    if (both) c.cityKeys = ['newtaipei', 'taoyuan'];
    else if (/龜山/.test(s)) c.cityKey = 'taoyuan';
    c.district = null; // 地區由郵遞區號限定，不用地址文字比對
    c.zone = /A7/i.test(s) ? 'A7' : (/A8/i.test(s) ? 'A8' : null);
    c.streetWhitelistKey = null;
    c.keywordTag = null;

    const room = last(/(\d+|[一二兩三四五六七八九十])\s*房\s*(以上)?/g);
    c.rooms = room ? (CN[room[1]] || parseInt(room[1], 10)) : null;
    c.roomsOrMore = !!(room && room[2]);

    c.minPrice = null;
    c.maxPrice = null;
    const range = last(/(\d+)\s*萬?\s*(?:到|~|－|—|-|至)\s*(\d+)\s*萬/g);
    const one = last(/(\d+)\s*萬\s*(以上|左右)?/g);
    if (range) {
        c.minPrice = +range[1];
        c.maxPrice = +range[2];
    } else if (one) {
        if (one[2] === '以上') c.minPrice = +one[1];
        else if (one[2] === '左右') { c.minPrice = Math.round(one[1] * 0.9); c.maxPrice = Math.round(one[1] * 1.1); }
        else c.maxPrice = +one[1];
    }

    const age = last(/(\d+)\s*年\s*(?:內|以內|以下)/g);
    c.maxAge = age ? +age[1] : null;

    const under = last(/(\d+(?:\.\d+)?)\s*坪\s*(?:以下|以內|內)/g);
    if (under) { c.maxArea = +under[1]; if (c.minArea === +under[1]) c.minArea = null; }

    c.parking = null;
    if (/(無車(?!站)|沒有?車(?!站)|(不要|不用|不需要?)車(?!站))/.test(s)) c.parking = false;
    else if (/車位|有車(?!站)|房車(?!站)|[含帶附平]車(?!站)/.test(s)) c.parking = true;

    c.mrt = /捷運|機捷/.test(s);
    if (c.nearKeywords) c.nearKeywords = c.nearKeywords.filter((k) => !/捷/.test(k));

    const type = TYPES.find((t) => t[0].test(s));
    c.typeFilter = type ? [type[1], type[2]] : null;
    c.presale = /預售/.test(s);
    const older = last(/(\d+)\s*年\s*以上/g);
    c.minAge = older ? +older[1] : null;
    const floorUp = last(/(\d+)\s*樓以上/g);
    const floorDown = last(/(\d+)\s*樓以下/g);
    c.minFloor = floorUp ? +floorUp[1] : null;
    c.maxFloor = floorDown ? +floorDown[1] : null;
    c.fresh = /標註全新/.test(s);
    c.road = /林口/.test(s) ? null : ([...ROADS.A7, ...ROADS.A8].find((r) => s.includes(r)) || null);
    return c;
}

function officialFilters(c) {
    const f = {};
    if (c.minPrice || c.maxPrice) f.q4 = `${c.minPrice || 0}_${c.maxPrice || 0}`;
    if (c.typeFilter) f[c.typeFilter[0]] = c.typeFilter[1];
    if (c.maxAge) f.q8 = `0_${c.maxAge}`;
    if (c.minAge) f.q8 = `${c.minAge}_0`;
    if (c.presale) f.q8 = '1';
    if (c.minFloor || c.maxFloor) f.q12 = `${c.minFloor || 0}_${c.maxFloor || 0}`;
    if (c.rooms) f.q9 = `${c.rooms}_${c.roomsOrMore ? 0 : c.rooms}`;
    if (c.mrt) f.q15 = '2';
    return f;
}

function parkingOf(raw) {
    const y = String(raw.y || '').trim();
    if (y === '無') return '無';
    return ['私有', '公有', '可購', '有車'].includes(y) ? '有' : '不明';
}

function zoneOf(address) {
    const a = String(address || '');
    return Object.keys(ROADS).find((z) => ROADS[z].some((r) => a.includes(r))) || '';
}

// 官網沒有提供的條件在這裡篩（分區、車位、坪數）
function matchesLocal(raw, c) {
    if (c.fresh && !/未住|沒住|未入住|全新/.test(JSON.stringify(raw))) return false;
    if (c.road && !String(raw.x || '').includes(c.road)) return false;
    if (c.zone && !(String(raw.x || '').includes('龜山') && zoneOf(raw.x) === c.zone)) return false;
    if (c.parking !== null && c.parking !== undefined && parkingOf(raw) !== (c.parking ? '有' : '無')) return false;
    const area = parseFloat(String(raw.a || '').replace(/[^\d.]/g, ''));
    if (c.minArea !== null && c.minArea !== undefined && !(area >= c.minArea)) return false;
    if (c.maxArea !== null && c.maxArea !== undefined && !(area <= c.maxArea)) return false;
    return true;
}

// 官網回傳的資料偶爾夾帶控制字元，直接 JSON.parse 會整個失敗
function parseListingJson(text) {
    return JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' '));
}

const cache = new Map();
const CACHE_MS = 3 * 60 * 1000;

async function fetchAll(cityKey, filters, post, onPage) {
    const city = CITIES[cityKey];
    const parts = ['2', '1', city.county, city.zip, ...Array(16).fill(''), '1', '0'];
    for (const [k, v] of Object.entries(filters)) parts[+k.slice(1)] = v;
    const key = parts.join('^');
    const hit = cache.get(key);
    if (hit && Date.now() - hit.time < CACHE_MS) {
        onPage(hit.items, 1, 1);
        return hit.items;
    }
    const get = async (page) => {
        const q = [...parts];
        q[20] = String(page);
        for (let attempt = 0; ; attempt += 1) {
            try {
                const data = parseListingJson(await post(q.join('^')));
                if (data.status !== 'ok') throw new Error(`官網回應 ${data.status}`);
                return data;
            } catch (error) {
                if (attempt >= 2) throw error;
            }
        }
    };
    const seen = new Set();
    const items = [];
    let done = 0;
    let total = 1;
    const take = (data) => {
        const fresh = (data.data || []).filter((x) => x.s && !seen.has(x.s));
        fresh.forEach((x) => seen.add(x.s));
        items.push(...fresh);
        done += 1;
        onPage(fresh, done, total);
    };
    const first = await get(1);
    total = parseInt(first.a, 10) || 1;
    take(first);
    let next = 2;
    await Promise.all(Array.from({ length: 5 }, async () => {
        while (next <= total) take(await get(next++));
    }));
    cache.set(key, { time: Date.now(), items });
    if (cache.size > 100) cache.delete(cache.keys().next().value);
    return items;
}

// 首頁按鈕：直接用官網的篩選代碼
const BUTTON_KEYS = ['q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q11', 'q12', 'q13', 'q14', 'q15', 'q16'];
function buttonSearch(spec) {
    const area = spec && spec.area;
    if (!['A7', 'A8', '林口'].includes(area)) return null;
    const filters = {};
    for (const k of BUTTON_KEYS) {
        const v = String((spec.q || {})[k] || '');
        if (k !== 'q9' && /^P?\d+(_\d+)*$/.test(v)) filters[k] = v;
    }
    // 房數可複選：官網一次只能查一種，分開查再合併
    const rooms = String((spec.q || {}).q9 || '').split(',').filter((v) => /^\d_\d$/.test(v));
    const filterSets = rooms.length ? rooms.map((v) => ({ ...filters, q9: v })) : [filters];
    const criteria = {
        cityKey: area === '林口' ? 'newtaipei' : 'taoyuan',
        zone: area === '林口' ? null : area,
        parking: spec.parking === '有' ? true : (spec.parking === '無' ? false : null),
        rooms: null, minPrice: null, maxPrice: null, maxAge: null, minArea: null, maxArea: null,
        nearKeywords: null, communityName: null
    };
    return { criteria, filterSets };
}

module.exports = { buttonSearch, refineCriteria, officialFilters, matchesLocal, parkingOf, zoneOf, parseListingJson, fetchAll };
