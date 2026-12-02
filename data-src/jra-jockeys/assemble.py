import sys,json,re,urllib.parse
sys.path.insert(0,'/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/scripts')
import parse_wiki as P
O='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
stats=json.load(open(O+'all_jockeys_stats.json'))
wiki=json.load(open(O+'wiki_pages.json'))
try: jp=json.load(open(O+'jra_profiles.json'))
except Exception: jp={}
ret={}
retall={}
for x in json.load(open(O+'jra_retired.json')):
  retall.setdefault(x['name'],[]).append(x['retired'])
  if x['name'] not in ret or x['retired']>ret[x['name']]['retired']: ret[x['name']]=x
cur={c['name']:c for c in json.load(open(O+'jra_current_index.json'))}
WIKI_TITLE={'斎藤博美':'斉藤博美','加藤和宏':'加藤和宏 (JRA)','宮田仁':'宮田仁 (競馬)','高橋司':'高橋司 (JRA)','佐藤照雄':'佐藤照雄 (競馬)',
  'M.デムーロ':'ミルコ・デムーロ','C.ルメール':'クリストフ・ルメール','C.デムーロ':'クリスチャン・デムーロ'}
for n in ['津田昭','伊藤正徳','内山正博','鈴木寿','小野次郎','佐藤哲三','高橋明','村山明','伊藤直人','吉田豊','吉田稔','酒井学','長谷川浩大','吉田隼人','田中健','佐々木大輔']:
  WIKI_TITLE[n]=n+' (競馬)'
# 本文から手で読んだもの（騎手の記事に騎手の表が無い・調教師の記事など）
TEXT={ '沢峰次':(1964,1977),'安藤正敏':(1959,1978),'湯浅三郎':(1959,1975),'北橋修二':(1955,1977),'福永甲':(1961,1978),
  '押田年郎':(1970,1998),'佐野清広':(1974,1993),'牧之瀬幸夫':(1976,1996),'簗田善則':(1963,1980)}
# 地方→JRA移籍：JRAの免許の年（Wikipediaの表の「初」か本文）
TRANSFER={'内田博幸':(1989,'大井',2008),'戸崎圭太':(1998,'大井',2013),'安藤勝己':(1976,'笠松',2003),'安藤光彰':(1976,'笠松',2007),
  '小牧太':(1985,'兵庫',2004),'岩田康誠':(1991,'兵庫',2006),'赤木高太郎':(1987,'地方',2004),'柴山雄一':(1998,'笠松',2005),'藤井勘一郎':(2006,'豪州',2019)}
FOREIGN_FULL={'M.デムーロ':2015,'C.ルメール':2015}  # Wikipedia本文：2015年にJRAの騎手免許試験に合格・3月1日からJRA所属
LOCAL_BY_LIST={'鈴木純児':'愛知','川島洋人':'北海道（引退）','千葉津代士':'北海道（引退）'}
JRA_GUESS={'米元孝一','川上征雄','中野勝也','岩崎善四郎','仁平健二'}
def url(title): return 'https://ja.wikipedia.org/wiki/'+urllib.parse.quote(title.replace(' ','_'))
rows=[]
for n,v in stats.items():
  if v['flatWins']<=0: continue
  r={'name':n,'rawNames':v['rawNames'],'flatWins':v['flatWins'],'flatRides':v['flatRides'],'g1Wins':v['g1Wins'],
     'firstWinYear':v['firstWinYear'],'lastWinYear':v['lastWinYear'],'firstRideYearInData':v['firstRideYear'],'lastRideYearInData':v['lastRideYear'],
     'jumpWins':v['jumpWins'],'arabWins':v['arabWins'],'byYear':v['byYear']}
  foreign=bool(re.match(r'^[A-Z]\.',n))
  title=WIKI_TITLE.get(n,n); page=wiki.get(title)
  if page and (P.is_dab(page['content'])): page=None
  r.update({'category':None,'jraDebut':None,'jraRetire':None,'firstLicenseAny':None,'retireNote':None,'sources':[],'wikiTitle':None,'notes':[]})
  ib=P.infobox(page['content']) if page else None
  if page and n not in TEXT and not ib: page=None
  if page: r['wikiTitle']=page['title']; r['sources'].append(url(page['title']))
  # Wikipedia
  wd=wr=None; org=''
  if ib:
    ys=P.years(ib.get('初')); wd=ys[0] if ys else None
    m=re.search(r'(\d{4})年\]*\s*[（(]\s*(?:JRA|中央)',ib.get('初','')); 
    if m: wd=int(m.group(1))
    ry=P.years(ib.get('引')); wr=ry[0] if ry else None
    org=ib.get('団','')
  elif n in TEXT: wd,wr=TEXT[n]
  if n in TRANSFER:
    r['firstLicenseAny']=TRANSFER[n][0]; r['notes'].append(f'{TRANSFER[n][1]}から移籍。JRAの免許は{TRANSFER[n][2]}年'); wd=TRANSFER[n][2]
  # JRA公式
  p=jp.get(n)
  if p:
    r['sources'].append('https://www.jra.go.jp/datafile/meikan/jretirement.html' if p['list']=='retired' else 'https://www.jra.go.jp/datafile/meikan/jockey.html')
    r['jraProfile']={'firstLicense':p['firstLicense'],'retired':p['retired'],'firstRide':p['firstRide'],'cname':p['cname']}
  if n in retall and len(retall[n])>1: r['notes'].append('JRA公式の引退騎手一覧に2回載っている（'+'・'.join(sorted(retall[n]))+'）。間に免許の無い期間がある')
  jd=int(p['firstLicense']) if p and p.get('firstLicense') else None
  jr=int(p['retired'][:4]) if p and p.get('retired') else (int(ret[n]['retired'][:4]) if n in ret else None)
  r['jraRetireDate']=(p['retired'] if p and p.get('retired') else (ret[n]['retired'] if n in ret else None))
  if ib and not r['jraRetireDate']:
    mm=re.search(r'(\d{4})年\]*\[*(\d+)月(\d+)日',ib.get('引',''))
    if mm: r['jraRetireDate']=f'{mm.group(1)}年{mm.group(2)}月{mm.group(3)}日（Wikipedia）'
  r['wikiDebut']=wd; r['wikiRetire']=wr; r['jraDebutOfficial']=jd; r['jraRetireOfficial']=jr
  # 区分
  local_org=bool(re.search(r'競馬組合|ホッカイドウ|特別区|競馬事業局|地方',org)) and 'JRA' not in org and '中央競馬会' not in org
  if foreign:
    r['category']='外国（JRA通年免許）' if n in FOREIGN_FULL else '外国（短期免許・来日時の騎乗）'
  elif n in TRANSFER: r['category']='地方・海外→JRA移籍'
  elif local_org: r['category']='地方（JRAの免許なし）'
  elif ib or n in TEXT or jd or n in ret or n in cur: r['category']='JRA'
  elif n in LOCAL_BY_LIST:
    r['category']='地方（JRAの免許なし）'; r['notes'].append('Wikipedia「騎手一覧」の地方競馬・'+LOCAL_BY_LIST[n]+'の欄に載っている'); r['sources'].append(url('騎手一覧'))
  elif n in JRA_GUESS:
    r['category']='JRA（推測）'; r['notes'].append('承認済みの出典にデビュー・引退の年が無い。1994年より前に引退したためJRA公式の引退騎手一覧に無く、Wikipediaに記事も無い。勝った馬の調教師がJRAの調教師なのでJRAの騎手と推測')
  else: r['category']='不明'
  if r['category'] in('JRA','地方・海外→JRA移籍','外国（JRA通年免許）'):
    r['jraDebut']=jd if jd else wd
    if n in TRANSFER or n in FOREIGN_FULL:
      r['jraDebut']=TRANSFER[n][2] if n in TRANSFER else FOREIGN_FULL[n]
      if jd: r['notes'].append(f'JRA公式の「初免許年」{jd}年は、所属前に短期・地方の立場でJRAで乗り始めた年（JRA所属は{r["jraDebut"]}年から）')
    r['jraRetire']=jr if jr else wr
    if n in cur and not r['jraRetire']: r['retireNote']='現役（JRA公式の騎手名鑑・2026年11月）'
    if jd and wd and jd!=wd and n not in TRANSFER and n not in FOREIGN_FULL: r['notes'].append(f'初免許年がJRA公式{jd}・Wikipedia{wd}で違う（JRA公式を採用）')
    if jr and wr and jr!=wr: r['notes'].append(f'引退年がJRA公式{jr}・Wikipedia{wr}で違う（JRA公式を採用）')
  rows.append(r)
rows.sort(key=lambda r:-r['flatWins'])
json.dump(rows,open(O+'jockeys_graded_winners.json','w'),ensure_ascii=False,indent=1)
import collections
print(collections.Counter(r['category'] for r in rows))
print('JRA系でデビュー不明',[r['name'] for r in rows if r['category'] in('JRA','地方・海外→JRA移籍','外国（JRA通年免許）') and not r['jraDebut']])
print('JRA系で引退不明（現役でない）',[r['name'] for r in rows if r['category'] in('JRA','地方・海外→JRA移籍','外国（JRA通年免許）') and not r['jraRetire'] and not r['retireNote']])
print('不明',[r['name'] for r in rows if r['category']=='不明'])
