# 3. 外国の騎手（短期免許など）の年ごとの来日の期間と同時期の人数／4. 外国馬に乗った外国の騎手
import json,re,csv,collections,datetime
R=json.load(open('rides.json'))
dot=re.compile(r'[.．]')
JRA_FROM={'C.ルメール':'2015-03-01','M.デムーロ':'2015-03-01'}
D=lambda s:datetime.date.fromisoformat(s)
def foreign_j(r):
  j=r['jockey']
  return bool(dot.search(j)) and not (j in JRA_FROM and r['date']>=JRA_FROM[j])
FR=[r for r in R if foreign_j(r)]
# 日本の重賞の勝ち（その年まで・通算）
wins_y=collections.Counter((r['jockey'],r['year']) for r in FR if r['pos']==1)
wins_tot=collections.Counter(r['jockey'] for r in FR if r['pos']==1)
rides_tot=collections.Counter(r['jockey'] for r in FR)
csvw={}
import gzip
for x in csv.DictReader(gzip.open('/home/user/Keiba_game/data-src/jra-jockeys/jockeys_graded_winners.csv.gz','rt')):
  if x['区分'].startswith('外国（短期'): csvw[x['騎手（正規の名前）']]=int(x['重賞勝ち数（平地）'])
GAP=60  # 重賞の騎乗が60日を超えてあいたら別の来日と見る
by=collections.defaultdict(list)
for r in FR: by[(r['jockey'],r['year'])].append(r)
def months(a,b):
  out=[];y,m=a.year,a.month
  while (y,m)<=(b.year,b.month): out.append(m); m+=1; y,m=(y+1,1) if m==13 else (y,m)
  return out
def mstr(ms):
  if not ms: return ''
  return f'{ms[0]}月' if len(ms)==1 else f'{ms[0]}〜{ms[-1]}月'
rows=[]
for (j,y),v in sorted(by.items(),key=lambda x:(x[0][1],x[0][0])):
  v.sort(key=lambda r:r['date'])
  cl=[[v[0]]]
  for r in v[1:]:
    if (D(r['date'])-D(cl[-1][-1]['date'])).days>GAP: cl.append([r])
    else: cl[-1].append(r)
  jpcl=[c for c in cl if any(not r['foreign_horse'] for r in c)]
  focl=[c for c in cl if all(r['foreign_horse'] for r in c)]
  for kind,cs in (('日本の馬にも乗った',jpcl),('外国馬だけ',focl)):
    if not cs: continue
    rr=[r for c in cs for r in c]
    d1,d2=D(rr[0]['date']),D(rr[-1]['date'])
    ms=months(d1,d2)
    if kind=='日本の馬にも乗った':
      if y<1994: sub='1994年より前（短期免許の制度の前。招待競走などと見られる）'
      elif (d2-d1).days<=3: sub='1つの週末だけ（短期免許か、招待・競走限定の免許のついでの騎乗かは見分けられない）'
      else: sub='短期免許（推定・2つ以上の週末に乗っている）'
      period=ms[:3]; cut=[m for m in ms[3:] if any(int(r['date'][5:7])==m for r in rr)]
      lost=sum(1 for r in rr if int(r['date'][5:7]) not in period)
      clus='・'.join(mstr(months(D(c[0]['date']),D(c[-1]['date']))) for c in cs)
      clus_period=[m for c in cs for m in months(D(c[0]['date']),D(c[-1]['date']))[:3]]
    else:
      sub='外国馬だけ（国際競走で外国馬に乗る「競走限定の騎手免許」と見られる）'
      period=sorted({int(r['date'][5:7]) for r in rr}); cut=[]; lost=0
      clus='・'.join(mstr(sorted({int(r['date'][5:7]) for r in c})) for c in cs); clus_period=period
    rows.append(dict(騎手=j,年=y,区分=kind,詳しい区分=sub,
      日本の馬の重賞騎乗=sum(1 for r in rr if not r['foreign_horse']),外国馬の重賞騎乗=sum(1 for r in rr if r['foreign_horse']),
      その年の重賞の勝ち=sum(1 for r in rr if r['pos']==1),
      最初の日=rr[0]['date'],最後の日=rr[-1]['date'],重賞に乗った月='・'.join(f'{m}月' for m in sorted({int(r['date'][5:7]) for r in rr})),
      期間_決まりどおり='・'.join(f'{m}月' for m in period),期間の月数=len(period),
      決まりで切られた月='・'.join(f'{m}月' for m in cut),切られた月の重賞騎乗=lost,
      来日のかたまり=clus,かたまりごとに3か月まで='・'.join(f'{m}月' for m in clus_period),
      乗ったレース=' / '.join(f"{r['date'][5:]} {r['race']} {r['horse']}{'（外国馬）' if r['foreign_horse'] else ''} {r['pos']}{'着' if isinstance(r['pos'],int) else ''}" for r in rr)))
# 同時期の人数（日本の馬にも乗った回だけ。決まりどおりの期間で数える）
def concurrency(rows,key,filt):
  mon=collections.defaultdict(list)
  for x in rows:
    if x['区分']!='日本の馬にも乗った' or not filt(x): continue
    for m in [int(s[:-1]) for s in x[key].split('・') if s]: mon[(x['年'],m)].append(x)
  return mon
def drop(lst,y):
  # 重賞の勝ちが少ない騎手から外す：その年の重賞の勝ち→その年までの通算の重賞の勝ち→その年の騎乗数
  def tot(j): return sum(v for (jj,yy),v in wins_y.items() if jj==j and yy<=y)
  s=sorted(lst,key=lambda x:(-x['その年の重賞の勝ち'],-tot(x['騎手']),-(x['日本の馬の重賞騎乗']+x['外国馬の重賞騎乗']),x['騎手']))
  return s[:5],s[5:],tot
M=[]
for label,key,filt in (('A 決まりどおり・1994年以降の全員','期間_決まりどおり',lambda x:x['年']>=1994),
                       ('B 決まりどおり・短期免許（推定）だけ','期間_決まりどおり',lambda x:x['詳しい区分'].startswith('短期免許')),
                       ('C かたまりごと・1994年以降の全員','かたまりごとに3か月まで',lambda x:x['年']>=1994),
                       ('D かたまりごと・短期免許（推定）だけ','かたまりごとに3か月まで',lambda x:x['詳しい区分'].startswith('短期免許'))):
  mon=concurrency(rows,key,filt)
  for (y,m),lst in sorted(mon.items()):
    keep,out,tot=drop(lst,y)
    M.append(dict(数え方=label,年=y,月=m,人数=len(lst),
      騎手='、'.join(f"{x['騎手']}（その年{x['その年の重賞の勝ち']}勝・通算{tot(x['騎手'])}勝）" for x in keep+out),
      外す騎手='、'.join(x['騎手'] for x in out)))
with open('short_term.csv','w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
with open('short_term_months.csv','w',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(M[0].keys())); w.writeheader(); w.writerows(M)
json.dump(rows,open('short_term.json','w'),ensure_ascii=False)
# ---- 報告用の集計
jp=[x for x in rows if x['区分']=='日本の馬にも乗った']
print('rows',len(rows),collections.Counter(x['詳しい区分'][:6] for x in rows))
st=[x for x in jp if x['年']>=1994]
print('1994+ 日本の馬にも乗った: 人',len({x['騎手'] for x in st}),'回',len(st),'年',min(x['年'] for x in st),max(x['年'] for x in st))
s2=[x for x in jp if x['詳しい区分'].startswith('短期免許')]
print('短期免許推定: 人',len({x['騎手'] for x in s2}),'回',len(s2),'年',min(x['年'] for x in s2),max(x['年'] for x in s2))
print('期間の月数(1994+)',collections.Counter(x['期間の月数'] for x in st))
print('期間の月数(短期推定)',collections.Counter(x['期間の月数'] for x in s2))
print('切られた回',sum(1 for x in st if x['決まりで切られた月']),'切られた騎乗',sum(x['切られた月の重賞騎乗'] for x in st))
print('かたまりが2つ以上',sum(1 for x in st if '・' in x['来日のかたまり']))
for lab in sorted({x['数え方'] for x in M}):
  over=[x for x in M if x['数え方']==lab and x['人数']>5]
  print(lab,'5人を超えた月',len(over),[(x['年'],x['月'],x['人数'],x['外す騎手']) for x in over])
print('pre1994 jp',[(x['騎手'],x['年'],x['最初の日']) for x in jp if x['年']<1994])
fo=[x for x in rows if x['区分']=='外国馬だけ']
print('外国馬だけ: 人',len({x['騎手'] for x in fo}),'回',len(fo))
# 58人の照合
names=set(x['騎手'] for x in rows)
print('csvの58人のうち見つからない',[n for n in csvw if n not in names])
print('重賞を勝っていない外国の騎手（日本の馬にも乗った回がある・1994年以降）',sorted({x['騎手'] for x in st}-set(csvw)))
