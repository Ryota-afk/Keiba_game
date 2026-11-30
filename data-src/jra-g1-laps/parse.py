"""JRA 過去GⅠ成績ページ（1986年以降）から、ラップ・上がり・通過順・各馬の着順/タイム/推定上りを抜き出す。
使い方: python3 -I parse.py <out.json> <dir1> [<dir2> ...]
同じファイル名が複数のdirにあれば後のdirを優先。
"""
import re, html, json, sys, os, glob

RACE_NAMES = {
    'afs': '朝日杯フューチュリティS', 'akiten': '天皇賞（秋）', 'arima': '有馬記念', 'derby': '東京優駿',
    'eliza': 'エリザベス女王杯', 'feb': 'フェブラリーS', 'haruten': '天皇賞（春）', 'hjf': '阪神ジュベナイルF',
    'hopeful': 'ホープフルS', 'jc': 'ジャパンカップ', 'jcd': 'チャンピオンズC（旧JCダート）', 'kikka': '菊花賞',
    'mile': 'マイルCS', 'nmc': 'NHKマイルC', 'oaks': '優駿牝馬', 'osaka': '大阪杯', 'ouka': '桜花賞',
    'satsuki': '皐月賞', 'shuka': '秋華賞', 'sprint': 'スプリンターズS', 'takamatsu': '高松宮記念',
    'takara': '宝塚記念', 'victoria': 'ヴィクトリアマイル', 'yasuda': '安田記念',
}
VENUES = ['東京', '中山', '京都', '阪神', '中京', '新潟', '福島', '小倉', '札幌', '函館']
Z2H = str.maketrans('０１２３４５６７８９：．', '0123456789:.')


def decode(b):
    for enc in ('utf-8', 'cp932'):
        try:
            return b.decode(enc)
        except UnicodeDecodeError:
            pass
    return b.decode('cp932', 'replace')


def clean(s):
    s = re.sub(r'<[^>]+>', ' ', s)
    s = html.unescape(s).replace('　', ' ')
    return re.sub(r'\s+', ' ', s).strip()


def text_lines(t):
    s = re.sub(r'<[^>]+>', '\n', t)
    s = html.unescape(s).replace('　', ' ')
    return [l.strip() for l in s.split('\n') if l.strip()]


def tsec(s):
    s = (s or '').translate(Z2H).strip()
    m = re.fullmatch(r'(?:(\d+):)?(\d+\.\d)', s)
    if not m:
        return None
    return round(int(m.group(1) or 0) * 60 + float(m.group(2)), 1)


def parse_corner(s):
    """通過順の文字列 → ({馬番: 順位}, 並び)。括弧内は同じ順位（前にいる頭数+1）。
    括弧内で*の付いた馬は単独でその順位、残りはその次の順位（JRAの各馬の欄と突き合わせて確認）。"""
    s = s.translate(Z2H)
    order = []  # list of groups: [(num, starred)]
    i = 0
    while i < len(s):
        c = s[i]
        if c == '(':
            j = s.find(')', i)
            grp = [(int(n), st == '*') for st, n in re.findall(r'(\*?)(\d+)', s[i + 1:j])]
            order.append(grp)
            i = j + 1
        elif c.isdigit() or c == '*':
            m = re.match(r'\*?\d+', s[i:])
            order.append([(int(m.group().lstrip('*')), False)])
            i += len(m.group())
        else:
            i += 1
    pos = {}
    rank = 1
    for g in order:
        if any(st for _, st in g) and len(g) > 1:
            for h, st in g:
                pos[h] = rank if st else rank + 1
        else:
            for h, _ in g:
                pos[h] = rank
        rank += len(g)
    return pos, [[h for h, _ in g] for g in order]


def parse_page(path):
    t = decode(open(path, 'rb').read())
    t = re.sub(r'<script.*?</script>', '', t, flags=re.S | re.I)
    t = re.sub(r'<!--.*?-->', '', t, flags=re.S)
    base = os.path.basename(path)[:-5]
    key, year = re.fullmatch(r'([a-z]+)(\d{4})', base).groups()
    r = {'key': key, 'race': RACE_NAMES.get(key, key), 'year': int(year), 'src': f'https://www.jra.go.jp/datafile/seiseki/g1/{key}/result/{base}.html'}
    L = text_lines(t)
    J = ' '.join(L)
    # date / venue
    m = re.search(r'(\d{4})年\s*(\d+)回\s*(\S+?)\s*(\d+)日\s*[(（]\s*(\d+)月\s*(\d+)日\s*[)）]\s*(\d+)\s*[Ｒ R]', J)
    if m:
        r['date'] = f'{m.group(1)}-{int(m.group(5)):02d}-{int(m.group(6)):02d}'
        r['venue'] = m.group(3)
        r['raceNo'] = int(m.group(7))
        r['format'] = 'old'
    else:
        m = re.search(r'(\d{4})?年?\s*(\d+)月\s*(\d+)日\s*（[^）]{1,5}）\s*(\d+)回\s*(\S+?)\s*(\d+)日', J)
        if m:
            r['date'] = f'{year}-{int(m.group(2)):02d}-{int(m.group(3)):02d}'
            r['venue'] = m.group(5)
            r['format'] = 'new'
            mm = re.search(r'alt="(\d+)レース"', t)
            if mm:
                r['raceNo'] = int(mm.group(1))
    # distance / surface
    m = re.search(r'コース：\s*([\d,]+)\s*メートル\s*（(芝|ダート)・([^）]*)）', J)
    if m:
        r['distance'] = int(m.group(1).replace(',', ''))
        r['surface'] = '芝' if m.group(2) == '芝' else 'ダ'
        r['turn'] = m.group(3).strip()
    else:
        m = re.search(r'(\d{4})\s*[ｍm]\s*(芝|ダート|ダ)・(\S+)', J)
        if m:
            r['distance'] = int(m.group(1))
            r['surface'] = '芝' if m.group(2) == '芝' else 'ダ'
            r['turn'] = m.group(3).strip()
    # weather / going
    m = re.search(r'天候\s*[：:]?\s*(\S+?)\s+(芝|ダート|ダ)\s*[：:]?\s*(良|稍重|重|不良)', J)
    if m:
        r['weather'] = m.group(1)
        r['going'] = m.group(3)
        if 'surface' not in r:
            r['surface'] = '芝' if m.group(2) == '芝' else 'ダ'
    # result table
    hm = re.search(r'<t[hd](?:\s[^>]*)?>\s*(?:<(?:strong|b|font|span)[^>]*>\s*)*着\s*(?:<br\s*/?>)?\s*順\s*(?:</[^>]+>\s*)*</t[hd]>', t, flags=re.I)
    horses = []
    if hm:
        ts = t.lower().rfind('<table', 0, hm.start())
        te = re.search(r'</table>', t[hm.start():], flags=re.I).end() + hm.start()
        tbl = t[ts:te]
        rows = re.findall(r'<tr[^>]*>(.*?)</tr>', tbl, flags=re.S | re.I)
        header = None
        for row in rows:
            cells = re.findall(r'<(t[hd])([^>]*)>(.*?)</\1>', row, flags=re.S | re.I)
            if not cells:
                continue
            if header is None:
                if any(clean(c[2]).replace(' ', '') == '着順' for c in cells):
                    header = []
                    for tag, attrs, body in cells:
                        name = re.sub(r'\s+', '', clean(body))
                        cs = re.search(r'colspan\s*=\s*"?(\d+)', attrs, flags=re.I)
                        k = int(cs.group(1)) if cs else 1
                        header += [name] * k
                continue
            vals = {}
            for idx, (tag, attrs, body) in enumerate(cells):
                if idx >= len(header):
                    break
                h = header[idx]
                if 'コーナー' in h:
                    vals['corner_li'] = [(clean(a).replace('通過順位', '').replace(' ', ''), clean(x)) for a, x in re.findall(r'<li[^>]*?title="([^"]*)"[^>]*>(.*?)</li>', body, flags=re.S | re.I)]
                elif h in vals:
                    vals[h] = vals[h] + ' ' + clean(body)
                else:
                    vals[h] = clean(body)
            if not vals.get('着順') and not vals.get('馬名'):
                continue
            num = re.sub(r'\D', '', (vals.get('馬番') or '').translate(Z2H))
            ho = {
                'place': vals.get('着順', '').translate(Z2H).strip(),
                'num': int(num) if num else None,
                'name': vals.get('馬名', '').strip(),
                'jockey': vals.get('騎手名') or vals.get('騎手'),
                'time': vals.get('タイム', '').strip(),
                'timeSec': tsec(vals.get('タイム')),
                'margin': vals.get('着差', '').strip(),
                'pop': vals.get('単勝人気'),
            }
            if '推定上り' in vals:
                ho['last3f'] = tsec(vals['推定上り'])
            if vals.get('corner_li'):
                cc = {a: int(x) for a, x in vals['corner_li'] if x.isdigit()}
                if cc:
                    ho['corner_col'] = cc
            horses.append(ho)
    r['horses'] = horses
    r['runners'] = len(horses)
    r['finishers'] = sum(1 for h in horses if h['place'].isdigit())
    # laps (HTML: the cell right after the "ハロンタイム" label cell)
    lm = list(re.finditer(r'<t[hd][^>]*>\s*(?:<[^>]+>\s*)*ハロンタイム[^<]*(?:</[^>]+>\s*)*</t[hd]>\s*<td[^>]*>(.*?)</td>', t, flags=re.S | re.I))
    if lm:
        seg = clean(lm[-1].group(1)).translate(Z2H)
        r['laps'] = [float(x) for x in re.findall(r'\d+\.\d', seg)]
        if not r['laps']:
            lab = clean(re.search(r'ハロンタイム[^<]*', t[lm[-1].start():]).group()).translate(Z2H)
            r['laps'] = [float(x) for x in re.findall(r'\d+\.\d', lab)]
        tail = clean(t[lm[-1].end():lm[-1].end() + 3000]).translate(Z2H)
        m = re.search(r'(?:上り\s*)?(?:4F\s*([\d.]+)\s*[-－]\s*)?3F\s*([\d.]+)', tail)
        if m:
            r['up4f'] = float(m.group(1)) if m.group(1) else None
            r['up3f'] = float(m.group(2))
    # corners (from HTML: label cell then string cell)
    corners = []
    for lab, body in re.findall(r'<t[hd][^>]*>\s*(?:<[^>]+>\s*)*(\d\s*コーナー[^<]*?)\s*(?:</[^>]+>\s*)*</t[hd]>\s*<td[^>]*>(.*?)</td>', t, flags=re.S | re.I):
        st = clean(body).replace(' ', '')
        if re.search(r'\d', st):
            corners.append({'label': clean(lab), 'str': st})
    if corners:
        r['corners'] = corners
    if 'distance' not in r and r.get('laps'):
        r['distance'] = 200 * len(r['laps'])  # ページに距離の行が無い（nmc2011）。ラップ本数から補う
        r['distanceInferred'] = True
    # winner time
    w = [h for h in horses if h['place'] == '1']
    if w:
        r['winTime'] = w[0]['time']
        r['winTimeSec'] = w[0]['timeSec']
    return r


def main():
    out = sys.argv[1]
    files = {}
    for d in sys.argv[2:]:
        for p in glob.glob(os.path.join(d, '*.html')):
            b = os.path.basename(p)
            if re.fullmatch(r'[a-z]+\d{4}\.html', b):
                files[b] = p
    races = []
    for b in sorted(files):
        y = int(re.search(r'\d{4}', b).group())
        k = re.match(r'[a-z]+', b).group()
        if y < 1986 or k not in RACE_NAMES:
            continue
        try:
            races.append(parse_page(files[b]))
        except Exception as e:
            print('ERR', b, e, file=sys.stderr)
    json.dump(races, open(out, 'w'), ensure_ascii=False, indent=0)
    print(len(races), 'races')


if __name__ == '__main__':
    main()
