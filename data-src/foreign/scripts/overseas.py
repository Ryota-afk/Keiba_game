# 2. 外国馬1頭ずつの海外の戦績（来日の時点まで）
import sys,json,csv,re,collections,unicodedata
sys.path.insert(0,'.')
from horsepage import parse,JP
F=json.load(open('foreign_horses.json'))
R=json.load(open('rides.json'))
def nm(s):
  s=unicodedata.normalize('NFKC',s); s=re.sub(r'\[FLAG:[^\]]*\]','',s); s=re.sub(r'[\s・ー―‐-]','',s); return s.replace('ヴ','ブ')
W=[d for d in json.load(open('wiki_foreign.json')) if '大井' not in d['_race'] and 'ジャンプ' not in d['_race']]
def wdate(s):
  m=re.search(r'(\d{4})年\s*(\d+)月\s*(\d+)日',s); return f'{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}' if m else None
GR={'GI':1,'GII':2,'GIII':3}
# Wikipedia「海外調教馬による日本への遠征」の「出走時の主な勝ち鞍」だけが手がかりの馬（優駿達の蹄跡に馬のページが無い10頭）
# 格は記事の括弧書きのとおり。括弧書きの無い勝ち鞍は「格の記載なし」とし、数えない。
WIKI_ONLY={
 ('ペティテート',1981):dict(g2w=1,main='ドラール賞（G2）'),
 ('ザフィルバート',1985):dict(main='エアニュージーランドS（格の記載なし）'),
 ('ドーン',1985):dict(g2w=2,main='ウニオンレネン（G2）、ハンザ大賞（G2）'),
 ('アワウェイバリースター',1986):dict(g2w=1,main='TVニュージーランドS（G2）'),
 ('ロータスプール',1993):dict(g3w=2,main='シーオーエリンH（G3）、キーンランドBCS（G3）'),
 ('セトステイヤー',1997):dict(main='ネヴィルセルウッドS（L）'),
 ('フィートソーファスト',2004):dict(main='アルシンダガスプリント（L）'),
 ('ジョイフルウィナー',2006):dict(g1w=1,main='クイーンズシルバージュビリーC（香G1＝香港の国内G1）'),
 ('ベンバウン',2006):dict(g3w=2,main='フライングファイブS（G3）2勝'),
 ('ブリザード',2017):dict(g3w=1,main='チャイニーズクラブチャレンジC（G3）'),
 ('ブリザード',2018):dict(g3w=1,main='チャイニーズクラブチャレンジC（G3）'),
}
def tier(c):
  if c['G1_1着']>0: return 'A 海外のG1を勝っている'
  if c['G1_2着']+c['G1_3着']>0: return 'B 海外のG1で2〜3着が最高'
  if c['G2_1着']+c['G3_1着']>0: return 'C 海外のG2・G3の勝ちが最高'
  if c['G2_2着']+c['G2_3着']+c['G3_2着']+c['G3_3着']>0: return 'D 海外のG2・G3で2〜3着が最高'
  return 'E 海外の重賞（G1〜G3）で3着以内なし'
out=[]
for r in F:
  key=(r['馬名'],r['生年'])
  prevjp=[x for x in R if nm(x['horse'])==nm(r['馬名']) and abs((x['year']-int(re.search(r'\d+',x['sexAge']).group()))-r['生年'])<=1 and x['date']<r['日付']]
  prev_top5=sum(1 for x in prevjp if isinstance(x['pos'],int) and x['pos']<=5)
  c={f'G{g}_{p}着':0 for g in (1,2,3) for p in (1,2,3)}
  notes=[]; mains=[]
  if r['優駿達の蹄跡の馬のページ']:
    info,rows=parse(r['優駿達の蹄跡の馬のページ'].split('/')[-1])
    ov=[x for x in rows if x['course'] not in JP and x['date']<r['日付']]
    if not ov: notes.append('優駿達の蹄跡の馬のページに、この回より前の海外の行が無い')
    for x in ov:
      g=GR.get(x['grade'])
      if g and isinstance(x['pos'],int) and x['pos']<=3: c[f'G{g}_{x["pos"]}着']+=1
    w1=[f"{x['race']}（{x['date'][:4]}）" for x in ov if x['grade']=='GI' and x['pos']==1]
    w23=[f"{x['race']}（{x['date'][:4]}）" for x in ov if x['grade'] in('GII','GIII') and x['pos']==1]
    if w1: mains=['G1 '+'、'.join(w1)]
    if w23: mains.append(('G2・G3 ' if not w1 else 'ほかにG2・G3 ')+('、'.join(w23[:6])+(f' ほか{len(w23)-6}勝' if len(w23)>6 else '')))
    if not w1:
      p=[f"{x['race']}{x['pos']}着（{x['date'][:4]}）" for x in ov if x['grade']=='GI' and isinstance(x['pos'],int) and 2<=x['pos']<=3]
      if p: mains.insert(0,'G1の2〜3着 '+'、'.join(p))
    if r['調教国'].startswith(('HKG','CAN')):
      GENERIC=('ハンデキャップ','一般競走','未勝利','条件','クレーミング','アローワンス','オープン','プレート','クラス','ＢＭ')
      u=[f"{x['race']}（{x['date'][:4]}）" for x in ov if not x['grade'] and x['pos']==1 and not any(g in x['race'] for g in GENERIC)]
      if u: notes.append(('香港' if r['調教国'].startswith('HKG') else 'カナダ')+'の格の表記が空欄の勝ち鞍（数えていない）：'+'、'.join(u))
    yrs=sorted({x['date'][:4] for x in ov})
    src='優駿達の蹄跡の馬のページ（'+r['優駿達の蹄跡の馬のページ']+f'）・海外の行{len(ov)}本（{yrs[0]}〜{yrs[-1]}）' if ov else '優駿達の蹄跡の馬のページ'
    sure='数えた'
  else:
    wk=WIKI_ONLY.get((r['馬名'],r['年']))
    c['G1_1着']=wk.get('g1w',0); c['G2_1着']=wk.get('g2w',0); c['G3_1着']=wk.get('g3w',0)
    mains=[wk['main']]
    src='Wikipedia日本語版「海外調教馬による日本への遠征」の「出走時の主な勝ち鞍」（優駿達の蹄跡に馬のページなし）'
    sure='勝ちだけ（主な勝ち鞍のみ・2〜3着は不明）'
    if 'G1' in wk.get('main','') and '香' in wk['main']: notes.append('香港の国内G1（国際格付けではない）')
  t=tier(c)
  if r['馬名']=='ジョイフルウィナー': t='A 海外のG1を勝っている（香港の国内G1）'
  # 南米・香港の古い格付けなどの注記
  out.append(dict(年=r['年'],日付=r['日付'],レース名=r['レース名'],着順=r['着順'],馬名=r['馬名'],生年=r['生年'],調教国=r['調教国'],騎手=r['騎手'],
    **c,段=t,主な勝ち鞍='／'.join(mains),数え方=sure,
    この回より前の日本の重賞の出走=len(prevjp),うち5着以内=prev_top5,出典=src,注記=' '.join(notes)))
with open('foreign_overseas.csv','w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(out[0].keys())); w.writeheader(); w.writerows(out)
json.dump(out,open('foreign_overseas.json','w'),ensure_ascii=False)
print('rows',len(out))
print('延べ',collections.Counter(x['段'][:1] for x in out))
first={}
for x in out: first.setdefault((x['馬名'],x['生年']),x)
print('馬（初めて5着以内の回）',collections.Counter(x['段'][:1] for x in first.values()))
last={}
for x in out: last[(x['馬名'],x['生年'])]=x
print('馬（最後の回）',collections.Counter(x['段'][:1] for x in last.values()))
print('2回目以降の来日（前に日本の重賞の出走あり）',sum(1 for x in out if x['この回より前の日本の重賞の出走']>0))
print('同じ馬が2回以上5着以内',sum(1 for k in first if sum(1 for x in out if (x['馬名'],x['生年'])==k)>1))
print('1着の段',collections.Counter(x['段'][:1] for x in out if x['着順']==1))
for x in out:
  if x['注記']: print(x['年'],x['馬名'],x['注記'])
