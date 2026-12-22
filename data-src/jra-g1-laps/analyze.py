"""races.json → races.csv / horses.csv / summary.txt
python3 -I analyze.py <races.json> <outdir>
"""
import json, sys, os, csv, statistics as st
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from parse import parse_corner

R = json.load(open(sys.argv[1]))
OUT = sys.argv[2]


def bounds(D, n):
    """各ラップの区間の終点（m）。距離が200で割り切れないときは最初が100m。"""
    first = D - 200 * (n - 1)
    b = [first]
    for _ in range(n - 1):
        b.append(b[-1] + 200)
    return first, b


def time_at(laps, D, x):
    """スタートから x m 地点までの時間（ラップ内は等速で補間）"""
    first, b = bounds(D, len(laps))
    t = 0.0
    prev = 0
    for lap, end in zip(laps, b):
        if x <= end:
            return t + lap * (x - prev) / (end - prev)
        t += lap
        prev = end
    return t


def era(y):
    return '1986-99' if y < 2000 else ('2000-09' if y < 2010 else '2010-26')


def fmt(xs, nd=2):
    if not xs:
        return '—'
    m = st.mean(xs)
    sd = st.pstdev(xs) if len(xs) > 1 else 0
    return f'{m:+.{nd}f}±{sd:.{nd}f}' if m < 0 or True else ''


def ms(xs, nd=2):
    if not xs:
        return '—'
    return f'{st.mean(xs):.{nd}f}（sd {st.pstdev(xs):.{nd}f}）'


rows = []
hrows = []
for r in R:
    D = r.get('distance')
    laps = r.get('laps') or []
    fin = [h for h in r['horses'] if h['place'].isdigit() and h.get('timeSec')]
    lead_time = min((h['timeSec'] for h in fin), default=None)
    ok_laps = bool(laps) and D and len(laps) == (D + 199) // 200 and lead_time and abs(sum(laps) - lead_time) <= 0.15
    rr = {k: r.get(k) for k in ('key', 'race', 'year', 'date', 'venue', 'raceNo', 'surface', 'distance', 'turn', 'weather', 'going', 'runners', 'finishers', 'winTime', 'winTimeSec', 'up4f', 'up3f')}
    rr['leadTimeSec'] = lead_time
    rr['laps'] = '-'.join(f'{x:.1f}' for x in laps)
    rr['lapsOk'] = ok_laps
    rr['src'] = r['src']
    if ok_laps:
        T = sum(laps)
        h = D / 2
        rr['firstHalf'] = round(time_at(laps, D, h), 2)
        rr['secondHalf'] = round(T - time_at(laps, D, h), 2)
        rr['halfDiff'] = round(rr['secondHalf'] - rr['firstHalf'], 2)  # +は後半が遅い
        rr['front3F'] = round(time_at(laps, D, 600), 2)
        rr['last3F_laps'] = round(T - time_at(laps, D, D - 600), 2)
        if D >= 2000:
            rr['first1000'] = round(time_at(laps, D, 1000), 2)
            rr['last1000'] = round(T - time_at(laps, D, D - 1000), 2)
            rr['diff1000'] = round(rr['last1000'] - rr['first1000'], 2)
        rr['avgF'] = round(T / D * 200, 3)
    l3 = [h['last3f'] for h in fin if h.get('last3f')]
    w = [h for h in r['horses'] if h['place'] == '1']
    if l3:
        rr['winnerLast3F'] = w[0].get('last3f') if w else None
        rr['medianLast3F'] = st.median(l3)
        rr['meanLast3F'] = round(st.mean(l3), 2)
        rr['sdLast3F'] = round(st.pstdev(l3), 2)
        rr['minLast3F'] = min(l3)
    cs = r.get('corners') or []
    rr['corners'] = ' | '.join(f"{c['label']}:{c['str']}" for c in cs)
    cpos = [(c['label'], parse_corner(c['str'])[0]) for c in cs]
    rr['nCorners'] = len(cs)
    if len(cpos) >= 2:
        a, b = cpos[0][1], cpos[-1][1]
        common = [h['num'] for h in fin if h['num'] in a and h['num'] in b]
        inv = 0
        pairs = 0
        for i in range(len(common)):
            for j in range(i + 1, len(common)):
                x, y = common[i], common[j]
                if a[x] != a[y]:
                    pairs += 1
                    if (a[x] - a[y]) * (b[x] - b[y]) < 0:
                        inv += 1
        rr['swapsFirstTo4C'] = inv
        rr['pairsFirstTo4C'] = pairs
        rr['meanAbsMoveFirstTo4C'] = round(st.mean(abs(a[n] - b[n]) for n in common), 2) if common else None
        # 4C → finish
        fp = {h['num']: int(h['place']) for h in fin}
        common2 = [n for n in fp if n in b]
        inv2 = pairs2 = 0
        for i in range(len(common2)):
            for j in range(i + 1, len(common2)):
                x, y = common2[i], common2[j]
                if b[x] != b[y] and fp[x] != fp[y]:
                    pairs2 += 1
                    if (b[x] - b[y]) * (fp[x] - fp[y]) < 0:
                        inv2 += 1
        rr['swaps4CToFinish'] = inv2
        rr['pairs4CToFinish'] = pairs2
    if cpos:
        rr['winner4C'] = ','.join(str(cpos[-1][1].get(h['num'])) for h in w)
    rows.append(rr)
    for h in r['horses']:
        hr = {'key': r['key'], 'year': r['year'], 'race': r['race'], 'surface': r.get('surface'), 'distance': D,
              'place': h['place'], 'num': h['num'], 'name': h['name'], 'jockey': (h.get('jockey') or '').strip(),
              'time': h['time'], 'timeSec': h['timeSec'], 'margin': h['margin'], 'pop': h.get('pop'),
              'last3f': h.get('last3f')}
        for i, (lab, p) in enumerate(cpos):
            hr[f'c{i + 1}_label'] = lab
            hr[f'c{i + 1}'] = p.get(h['num'])
        if cpos:
            hr['firstCorner'] = cpos[0][1].get(h['num'])
            hr['lastCorner'] = cpos[-1][1].get(h['num'])
        hrows.append(hr)

# write CSVs
rk = []
for x in rows:
    for k in x:
        if k not in rk:
            rk.append(k)
with open(os.path.join(OUT, 'races.csv'), 'w', newline='') as f:
    wr = csv.DictWriter(f, fieldnames=rk)
    wr.writeheader()
    wr.writerows(rows)
hk = ['key', 'year', 'race', 'surface', 'distance', 'place', 'num', 'name', 'jockey', 'time', 'timeSec', 'margin', 'pop', 'last3f', 'firstCorner', 'lastCorner'] + [f'c{i}{s}' for i in range(1, 5) for s in ('_label', '')]
with open(os.path.join(OUT, 'horses.csv'), 'w', newline='') as f:
    wr = csv.DictWriter(f, fieldnames=hk)
    wr.writeheader()
    wr.writerows(hrows)

# ---------- summary ----------
P = []


def out(s=''):
    P.append(s)


def cat(x):
    return f"{x['surface']}{x['distance']}"


def yrs(xs):
    ys = sorted(set(x['year'] for x in xs))
    return f'{len(xs)}本・{ys[0]}〜{ys[-1]}の{len(ys)}年分' if ys else '0本'


good = [x for x in rows if x.get('lapsOk')]
out(f'全レース {len(rows)}本 / ラップの合計が先頭の馬のタイムと±0.15秒で合い、本数も距離と合うもの {len(good)}本')
bad = [x for x in rows if not x.get('lapsOk')]
out('ラップが使えないもの: ' + ', '.join(f"{x['key']}{x['year']}" for x in bad))
up_mismatch = [x for x in good if x.get('up3f') is not None and abs(x['up3f'] - x['last3F_laps']) > 0.15]
out(f'ページの「上り3F」と最後の3ラップの合計が0.15秒より食い違うもの: {len(up_mismatch)}本 ' + ', '.join(f"{x['key']}{x['year']}({x['up3f']} vs {x['last3F_laps']})" for x in up_mismatch[:10]))
out()

for label, flt in (('全馬場', lambda x: True), ('良馬場のみ', lambda x: x.get('going') == '良')):
    out(f'## A. 前半と後半の速さの配分（{label}）。差＝後半−前半（秒）。＋は後半が遅い')
    out('| 芝ダ・距離 | 本数（年） | 平均1F（秒） | 前半半分−後半半分の差 | 前半1000m−後半1000mの差 | 前3F | 上がり3F（レース） | 前3F−上がり3Fの差 |')
    out('|---|---|---|---|---|---|---|---|')
    g = defaultdict(list)
    for x in good:
        if flt(x):
            g[cat(x)].append(x)
    for k in sorted(g, key=lambda s: (s[0] != '芝', int(s[1:].lstrip('ダ')) if s[1:].lstrip('ダ').isdigit() else 0)):
        xs = g[k]
        hd = [x['halfDiff'] for x in xs]
        d1000 = [x['diff1000'] for x in xs if 'diff1000' in x]
        f3 = [x['front3F'] for x in xs]
        l3 = [x['last3F_laps'] for x in xs]
        out(f"| {k} | {yrs(xs)} | {st.mean(x['avgF'] for x in xs):.2f} | {fmt(hd)} | {fmt(d1000) if d1000 else '—'} | {ms(f3)} | {ms(l3)} | {fmt([b - a for a, b in zip(l3, f3)])} |")
    out()

out('## B. 時代別（良馬場のみ）。前半半分−後半半分の差（秒、＋は後半が遅い）')
out('| 芝ダ・距離 | 1986-99 | 2000-09 | 2010-26 |')
out('|---|---|---|---|')
g = defaultdict(lambda: defaultdict(list))
for x in good:
    if x.get('going') == '良':
        g[cat(x)][era(x['year'])].append(x['halfDiff'])
for k in sorted(g, key=lambda s: (s[0] != '芝', int(s[1:].lstrip('ダ')))):
    cells = []
    for e in ('1986-99', '2000-09', '2010-26'):
        v = g[k][e]
        cells.append(f'{fmt(v)}（{len(v)}本）' if v else '—')
    out(f'| {k} | ' + ' | '.join(cells) + ' |')
out()

out('## C. 上がり3F（各馬の推定上り。2006年〜）。良馬場のみ')
out('| 芝ダ・距離 | 本数（年） | レースの上がり3F | 勝ち馬の上がり | 全馬の平均 | 全馬のばらつき（1レース内のsdの平均） | 勝ち馬−レース | 勝ち馬がメンバー最速だった割合 |')
out('|---|---|---|---|---|---|---|---|')
g = defaultdict(list)
for x in good:
    if x.get('going') == '良' and x.get('winnerLast3F'):
        g[cat(x)].append(x)
for k in sorted(g, key=lambda s: (s[0] != '芝', int(s[1:].lstrip('ダ')))):
    xs = g[k]
    allh = [h['last3f'] for h in hrows if h['last3f'] and h['place'].isdigit() and f"{h['surface']}{h['distance']}" == k and any(x['key'] == h['key'] and x['year'] == h['year'] for x in xs)]
    fastest = sum(1 for x in xs if x['winnerLast3F'] <= x['minLast3F']) / len(xs)
    out(f"| {k} | {yrs(xs)} | {ms([x['up3f'] for x in xs])} | {ms([x['winnerLast3F'] for x in xs])} | {ms(allh)}（{len(allh)}頭） | {st.mean(x['sdLast3F'] for x in xs):.2f} | {fmt([x['winnerLast3F'] - x['up3f'] for x in xs])} | {fastest:.0%} |")
out()

# corners
cr = [x for x in rows if x.get('nCorners', 0) >= 1]
out(f'## D. 4コーナーの順位と着順（通過順のあるレース {len(cr)}本）')
out('勝ち馬の4コーナー（最後のコーナー）の順位の分布と、その順位にいた馬が勝った割合')
hs = [h for h in hrows if h.get('lastCorner') and h['place'].isdigit()]


def bucket(p):
    return '1' if p == 1 else '2' if p == 2 else '3' if p == 3 else '4-5' if p <= 5 else '6-9' if p <= 9 else '10-'


groups = {'全部': lambda h: True, '芝1200': lambda h: h['surface'] == '芝' and h['distance'] == 1200, '芝1600': lambda h: h['surface'] == '芝' and h['distance'] == 1600,
          '芝1800-2200': lambda h: h['surface'] == '芝' and 1800 <= h['distance'] <= 2200, '芝2400-2500': lambda h: h['surface'] == '芝' and 2400 <= h['distance'] <= 2500,
          '芝3000-3200': lambda h: h['surface'] == '芝' and h['distance'] >= 3000, 'ダ全部': lambda h: h['surface'] == 'ダ'}
out('| 区分 | 本数（年） | 勝ち馬の4角：1番手 | 2番手 | 3番手 | 4-5 | 6-9 | 10番手以下 | 3番手以内の累計 | 5番手以内の累計 |')
out('|---|---|---|---|---|---|---|---|---|---|')
for gname, fn in groups.items():
    win = [h for h in hs if h['place'] == '1' and fn(h)]
    races = {(h['key'], h['year']) for h in win}
    ys = sorted({h['year'] for h in win})
    cnt = defaultdict(int)
    for h in win:
        cnt[bucket(h['lastCorner'])] += 1
    n = len(win)
    le3 = sum(1 for h in win if h['lastCorner'] <= 3)
    le5 = sum(1 for h in win if h['lastCorner'] <= 5)
    out(f"| {gname} | {len(races)}本・{ys[0]}〜{ys[-1]}の{len(ys)}年分 | " + ' | '.join(f"{cnt[b] / n:.0%}" for b in ('1', '2', '3', '4-5', '6-9', '10-')) + f' | {le3 / n:.0%} | {le5 / n:.0%} |')
out()
out('その順位で4コーナーを回った馬の勝率（＝勝った頭数÷その順位にいた頭数。同じ順位を分け合った馬も含む）')
out('| 区分 | 1番手 | 2番手 | 3番手 | 4-5 | 6-9 | 10番手以下 |')
out('|---|---|---|---|---|---|---|')
for gname, fn in groups.items():
    tot = defaultdict(int)
    wn = defaultdict(int)
    for h in hs:
        if fn(h):
            b = bucket(h['lastCorner'])
            tot[b] += 1
            wn[b] += h['place'] == '1'
    out(f'| {gname} | ' + ' | '.join(f"{wn[b] / tot[b]:.1%}（{tot[b]}頭）" for b in ('1', '2', '3', '4-5', '6-9', '10-')) + ' |')
out()
out('## E. 順位の入れ替わり（最初のコーナー→4コーナー、4コーナー→ゴール）。完走馬だけで数えた')
out('入れ替わり＝「最初のコーナーでAがBより前、4コーナーでBがAより前」になった2頭の組の数（同じ順位の組は数えない）')
out('| 区分 | 本数（年） | 頭数の平均 | 最初→4角の入れ替わり（組） | 全組に対する割合 | 1頭あたりの順位の動き（絶対値の平均） | 4角→ゴールの入れ替わり（組） | 全組に対する割合 |')
out('|---|---|---|---|---|---|---|---|')
rg = {'全部': lambda x: True, '芝1200': lambda x: x['surface'] == '芝' and x['distance'] == 1200, '芝1600': lambda x: x['surface'] == '芝' and x['distance'] == 1600,
      '芝1800-2200': lambda x: x['surface'] == '芝' and 1800 <= x['distance'] <= 2200, '芝2400-2500': lambda x: x['surface'] == '芝' and 2400 <= x['distance'] <= 2500,
      '芝3000-3200': lambda x: x['surface'] == '芝' and x['distance'] >= 3000, 'ダ全部': lambda x: x['surface'] == 'ダ'}
for gname, fn in rg.items():
    xs = [x for x in rows if x.get('pairsFirstTo4C') and fn(x)]
    if not xs:
        continue
    out(f"| {gname} | {yrs(xs)} | {st.mean(x['finishers'] for x in xs):.1f} | {ms([x['swapsFirstTo4C'] for x in xs], 1)} | {st.mean(x['swapsFirstTo4C'] / x['pairsFirstTo4C'] for x in xs):.1%} | {ms([x['meanAbsMoveFirstTo4C'] for x in xs], 2)} | {ms([x['swaps4CToFinish'] for x in xs], 1)} | {st.mean(x['swaps4CToFinish'] / x['pairs4CToFinish'] for x in xs):.1%} |")
out()
out('最初のコーナーの名前の内訳（最初に載っているコーナー）: ' + str(dict(sorted(defaultdict(int, {k: sum(1 for x in rows if x.get("corners", "").startswith(k)) for k in ("1コーナー", "2コーナー", "3コーナー")}).items()))))

# per-distance normalised lap shape (良)
out()
out('## F. 1ハロンごとの速さの形（良馬場。各ラップ÷そのレースの平均1F、1より小さいほど速い。距離が200で割り切れないものは1本目が100m）')
g = defaultdict(list)
for x in good:
    if x.get('going') == '良':
        g[cat(x)].append(x)
for k in sorted(g, key=lambda s: (s[0] != '芝', int(s[1:].lstrip('ダ')))):
    xs = g[k]
    D = xs[0]['distance']
    L = [list(map(float, x['laps'].split('-'))) for x in xs]
    n = len(L[0])
    first, _ = bounds(D, n)
    prof = []
    for i in range(n):
        vals = []
        for x, l in zip(xs, L):
            seg = first if i == 0 else 200
            vals.append(l[i] / (x['avgF'] * seg / 200))
        prof.append(st.mean(vals))
    out(f"{k}（{yrs(xs)}）: " + ' '.join(f'{v:.3f}' for v in prof))

open(os.path.join(OUT, 'summary.txt'), 'w').write('\n'.join(P) + '\n')
print('\n'.join(P))
